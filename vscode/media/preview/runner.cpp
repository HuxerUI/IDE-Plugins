#include <huxerui/file.h>
#include <huxerui/huxerui.h>

#include <condition_variable>
#include <cstdio>
#include <iostream>
#include <mutex>
#include <queue>
#include <sstream>
#include <thread>
#include <variant>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#else
#include <unistd.h>
#endif

namespace huxerui_vscode_preview {
huxerui::View Render();
}

namespace {
using namespace huxerui;

// Reserve the original pipe for bitmaps. Application logs belong on stderr.
FILE* OpenFrames() {
  std::cout.flush();
#ifdef _WIN32
  const int fd = _dup(_fileno(stdout));
  if (fd < 0 || _setmode(fd, _O_BINARY) < 0 || _dup2(_fileno(stderr), _fileno(stdout)) < 0) return nullptr;
  return _fdopen(fd, "wb");
#else
  const int fd = dup(STDOUT_FILENO);
  if (fd < 0 || dup2(STDERR_FILENO, STDOUT_FILENO) < 0) return nullptr;
  return fdopen(fd, "wb");
#endif
}

using Work = std::function<void()>;
using Message = std::variant<Work, std::string>;

class Dispatcher {
public:
  void Post(Message message) {
    std::lock_guard guard(mutex_);
    messages_.push(std::move(message));
    ready_.notify_one();
  }

  Message Next() {
    std::unique_lock guard(mutex_);
    ready_.wait(guard, [&] { return !messages_.empty(); });
    auto message = std::move(messages_.front());
    messages_.pop();
    return message;
  }

private:
  std::mutex mutex_;
  std::condition_variable ready_;
  std::queue<Message> messages_;
};

class PreviewRuntime final : public Runtime, public PlatformResources {
public:
  PreviewRuntime(const Application& app, const std::shared_ptr<Dispatcher>& dispatcher, float scale)
      : Runtime([dispatcher](Work work) { dispatcher->Post(std::move(work)); }), scale_(scale) {
    InitializeApplication(app, std::nullopt, ApplicationLifecycleState::Active);
  }

  ~PreviewRuntime() override { Retire(); }
  bool Running() const { return IsInitialized(); }
  PlatformResources* Resources() noexcept override { return this; }
  ResourceConfiguration Configuration() const override { return {.display_scale = scale_}; }

  void SetScale(float scale) {
    if (scale_ == scale) return;
    scale_ = scale;
    UpdateResourceConfiguration(Configuration());
  }

  std::optional<InputStream> OpenRead(std::string_view path) override {
    auto result = resources_.Resolve(path).OpenRead();
    if (result.Succeeded()) return std::move(result).Value();
    if (result.Error().code == IoErrorCode::NotFound) return std::nullopt;
    throw std::runtime_error(result.Error().message);
  }

private:
  void OnRuntimeStopped() override {}
  File resources_{"resources"};
  float scale_;
};

class TextInput final : public PlatformTextInput {
public:
  TextInputSessionId active = 0;

  void Start(TextInputSessionId id, const TextInputConfiguration&, const TextInputState&,
             const TextInputGeometry&) override { active = id; }
  void Update(TextInputSessionId, const TextInputState&, const TextInputGeometry&) override {}
  void Restart(TextInputSessionId, const TextInputConfiguration&, const TextInputState&,
               const TextInputGeometry&) override {}
  void Stop(TextInputSessionId id) override {
    if (active == id) active = 0;
  }
};

Key KeyboardKey(const std::string& code) {
  if (code.size() == 4 && code.starts_with("Key") && code[3] >= 'A' && code[3] <= 'Z') {
    return static_cast<Key>(static_cast<int>(Key::A) + code[3] - 'A');
  }
  if (code.size() == 6 && code.starts_with("Digit") && code[5] >= '0' && code[5] <= '9') {
    return static_cast<Key>(static_cast<int>(Key::Digit0) + code[5] - '0');
  }
  static const std::pair<std::string_view, Key> keys[] = {
      {"Backspace", Key::Backspace}, {"Tab", Key::Tab}, {"Enter", Key::Enter}, {"NumpadEnter", Key::NumpadEnter},
      {"Escape", Key::Escape}, {"Space", Key::Space}, {"Insert", Key::Insert}, {"Delete", Key::Delete},
      {"Home", Key::Home}, {"End", Key::End}, {"PageUp", Key::PageUp}, {"PageDown", Key::PageDown},
      {"ArrowLeft", Key::ArrowLeft}, {"ArrowRight", Key::ArrowRight}, {"ArrowUp", Key::ArrowUp},
      {"ArrowDown", Key::ArrowDown}, {"ShiftLeft", Key::ShiftLeft}, {"ShiftRight", Key::ShiftRight},
      {"ControlLeft", Key::ControlLeft}, {"ControlRight", Key::ControlRight}, {"AltLeft", Key::AltLeft},
      {"AltRight", Key::AltRight}, {"MetaLeft", Key::MetaLeft}, {"MetaRight", Key::MetaRight}};
  for (const auto& [name, key] : keys) {
    if (code == name) return key;
  }
  return Key::Unknown;
}

KeyModifiers Modifiers(int flags) {
  return {bool(flags & 1), bool(flags & 2), bool(flags & 4), bool(flags & 8)};
}

void Input(OffscreenSession& session, const TextInput& text, const std::string& command, std::istream& args) {
  int flags;
  if (command == "pointer") {
    PointerEvent event;
    int phase, device, changed, buttons;
    if (!(args >> phase >> event.pointer_id >> event.position.x >> event.position.y >>
          device >> changed >> buttons >> flags)) return;
    event.type = static_cast<PointerEventType>(phase);
    event.device_kind = static_cast<PointerDeviceKind>(device);
    event.changed_button = static_cast<PointerButton>(changed);
    event.pressed_buttons = static_cast<PointerButton>(buttons);
    event.modifiers = Modifiers(flags);
    session.SendPointerEvent(event);
  } else if (command == "scroll") {
    ScrollInputEvent event;
    if (!(args >> event.position.x >> event.position.y >> event.delta_x >> event.delta_y >> flags)) return;
    event.modifiers = Modifiers(flags);
    session.SendScrollInput(event);
  } else if (command == "key") {
    KeyEvent event;
    std::string code;
    bool up;
    if (!(args >> up >> code >> flags >> event.repeat)) return;
    event.type = up ? KeyEventType::Up : KeyEventType::Down;
    event.key = KeyboardKey(code);
    event.modifiers = Modifiers(flags);
    if (!up && args.get() == ' ') std::getline(args, event.text);
    session.SendKeyEvent(event);
  } else if (command == "text" && text.active && args.get() == ' ') {
    TextInputCommand commit{.kind = TextInputCommandKind::CommitText};
    std::getline(args, commit.text);
    session.SendTextInputCommands({text.active, {std::move(commit)}});
  }
}

void Run(FILE* frames, Size size, float scale) {
  const Application app{huxerui_vscode_preview::Render, {.show_debug_overlay = false}};
  auto dispatcher = std::make_shared<Dispatcher>();
  PreviewRuntime runtime(app, dispatcher, scale);
  auto session = UseApplication().CreateOffscreenSession(huxerui_vscode_preview::Render, size);
  auto text = std::make_shared<TextInput>();
  session.SetPlatformTextInput(text);

  bool dirty = true;
  bool awaiting = false;
  session.SetFrameCallback([&] { dirty = true; });
  // Only the application thread touches the session. EOF closes the preview.
  std::thread([dispatcher] {
    std::string line;
    while (std::getline(std::cin, line)) dispatcher->Post(std::move(line));
    dispatcher->Post(std::string{});
  }).detach();

  while (runtime.Running()) {
    if (dirty && !awaiting) {
      dirty = false;
      auto frame = session.RenderBitmap(scale);
      if (!frame.Succeeded()) {
        throw std::runtime_error(frame.Error() == SnapshotError::UnsupportedContent
            ? "The scene contains content unsupported by offscreen rendering." : "Could not render the preview bitmap.");
      }
      const auto& bitmap = frame.Value();
      const std::uint32_t header[] = {bitmap.PixelWidth(), bitmap.PixelHeight(),
          static_cast<std::uint32_t>(size.width), static_cast<std::uint32_t>(size.height)};
      const auto pixels = bitmap.Pixels();
      if (std::fwrite(header, sizeof(header), 1, frames) != 1 ||
          std::fwrite(pixels.data(), 1, pixels.size(), frames) != pixels.size() || std::fflush(frames) != 0) break;
      awaiting = true;
    }

    auto message = dispatcher->Next();
    if (auto work = std::get_if<Work>(&message)) {
      (*work)();
      continue;
    }
    std::istringstream args(std::get<std::string>(message));
    std::string command;
    if (!(args >> command)) break;
    if (command == "ack") {
      awaiting = false;
    } else if (command == "resize") {
      if (!(args >> size.width >> size.height >> scale)) break;
      runtime.SetScale(scale);
      session.Resize(size);
      dirty = true;
    } else {
      Input(session, *text, command, args);
      // Input can consume a pending layout before its scheduled callback runs.
      dirty = true;
    }
  }
}
} // namespace

int main() {
  try {
    auto frames = OpenFrames();
    if (!frames) throw std::runtime_error("Could not open the preview frame pipe.");
    std::string first;
    if (!std::getline(std::cin, first)) return 0;
    std::istringstream args(first);
    std::string command;
    huxerui::Size size;
    float scale;
    if (!(args >> command >> size.width >> size.height >> scale) || command != "resize") return 1;
    Run(frames, size, scale);
    std::fclose(frames);
    return 0;
  } catch (const std::exception& error) {
    std::cerr << error.what() << std::endl;
    return 1;
  }
}
