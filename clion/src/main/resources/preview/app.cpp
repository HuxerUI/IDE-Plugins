#include <huxerui/huxerui.h>
#include <huxerui/file.h>

#include <condition_variable>
#include <iostream>
#include <mutex>
#include <optional>
#include <queue>
#include <stdexcept>

namespace huxerui_clion_preview {
huxerui::View Render();
}

namespace {

using namespace huxerui;

struct Viewport {
  Size size;
  bool dark;
  long long session;
};

std::optional<Viewport> ReadViewport() {
  int width, height;
  bool dark;
  long long session;
  if (!(std::cin >> width >> height >> dark >> session)) {
    if (std::cin.eof()) return std::nullopt;
    throw std::runtime_error("Invalid preview request.");
  }
  if (width < 1 || width > 4096 || height < 1 || height > 4096) {
    throw std::runtime_error("Invalid preview dimensions.");
  }
  return Viewport{{static_cast<float>(width), static_cast<float>(height)}, dark, session};
}

class PreviewRuntime final : public Runtime, private PlatformResources {
public:
  explicit PreviewRuntime(File resources)
      : Runtime([this](auto work) {
          std::lock_guard lock(mutex_);
          pending_.push(std::move(work));
          ready_.notify_one();
        }), resources_(std::move(resources)) {}

  ~PreviewRuntime() override {
    Retire();
  }

  int Run(const Application& application) {
    InitializeApplication(application, std::nullopt);
    UseApplicationTaskScope().Launch(RenderFrames());
    while (!stopped_) {
      std::function<void()> work;
      {
        std::unique_lock lock(mutex_);
        ready_.wait(lock, [this] { return !pending_.empty(); });
        work = std::move(pending_.front());
        pending_.pop();
      }
      work();
    }
    return exit_code_;
  }

private:
  Task<void> RenderFrames() {
    try {
      const File pending("frame.tmp");
      const File frame("frame.png");
      std::optional<OffscreenSession> session;
      long long current = -1;
      // Keep dispatching application tasks while the IDE waits for another refresh.
      while (auto viewport = co_await RunWorker(ReadViewport)) {
        if (!session || current != viewport->session) {
          session.reset();
          auto content = [dark = viewport->dark]() -> View {
            if (dark) return FlatDarkTheme(Scope(huxerui_clion_preview::Render));
            return huxerui_clion_preview::Render();
          };
          session.emplace(UseApplication().CreateOffscreenSession(content, viewport->size));
          current = viewport->session;
        } else {
          session->Resize(viewport->size);
        }
        auto image = session->RenderBitmap();
        if (!image.Succeeded()) {
          if (image.Error() == SnapshotError::UnsupportedContent) {
            throw std::runtime_error("This View contains content that cannot be rendered offscreen.");
          }
          throw std::runtime_error("Could not render the offscreen preview.");
        }
        // Publish only complete frames. The IDE removes the previous frame before each request.
        if (!co_await image.Value().SaveAsync(pending, ImageEncodeOptions{}) || !pending.MoveTo(frame)) {
          throw std::runtime_error("Could not publish the preview PNG.");
        }
      }
    } catch (const std::exception& error) {
      std::cerr << error.what() << '\n';
      exit_code_ = 1;
    }
    RequestShutdown();
  }

  PlatformResources* Resources() noexcept override {
    return this;
  }

  ResourceConfiguration Configuration() const override {
    return {};
  }

  std::optional<InputStream> OpenRead(std::string_view package_path) override {
    auto stream = resources_.Resolve(package_path).OpenRead();
    if (stream.Succeeded()) return std::move(stream).Value();
    if (stream.Error().code == IoErrorCode::NotFound) return std::nullopt;
    throw std::runtime_error(stream.Error().message);
  }

  void OnRuntimeStopped() override {
    stopped_ = true;
  }

  File resources_;
  std::mutex mutex_;
  std::condition_variable ready_;
  std::queue<std::function<void()>> pending_;
  bool stopped_ = false;
  int exit_code_ = 0;
};

} // namespace

int main() {
  try {
    auto resources = huxerui::File("preview-resources.txt").ReadString();
    if (!resources.Succeeded()) throw std::runtime_error(resources.Error().message);
    const huxerui::Application application{huxerui_clion_preview::Render, {.show_debug_overlay = false}};
    PreviewRuntime runtime{huxerui::File(resources.Value())};
    return runtime.Run(application);
  } catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
  }
}
