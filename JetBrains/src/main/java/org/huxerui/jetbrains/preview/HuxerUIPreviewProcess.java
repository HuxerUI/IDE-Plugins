package org.huxerui.jetbrains.preview;

import com.intellij.execution.ExecutionException;
import com.intellij.execution.process.KillableProcessHandler;
import com.intellij.execution.process.ProcessEvent;
import com.intellij.execution.process.ProcessListener;
import com.intellij.execution.process.ProcessOutputTypes;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.util.Key;
import org.huxerui.jetbrains.cli.HuxerUICommand;
import org.jetbrains.annotations.NotNull;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;

final class HuxerUIPreviewProcess implements AutoCloseable {
    private static final int output_limit = 8192;
    private final KillableProcessHandler process_;
    private final Path frame_;
    private final StringBuffer output_ = new StringBuffer();

    HuxerUIPreviewProcess(Path executable, Path app) throws ExecutionException {
        frame_ = app.resolve("frame.png");
        process_ = new KillableProcessHandler(HuxerUICommand.LocalCommand(executable.toString(), app, List.of())
                .withCharset(StandardCharsets.UTF_8));
        process_.addProcessListener(new ProcessListener() {
            @Override
            public synchronized void onTextAvailable(@NotNull ProcessEvent event, @NotNull Key output_type) {
                if (output_type != ProcessOutputTypes.SYSTEM) {
                    output_.append(event.getText());
                    if (output_.length() > output_limit) {
                        output_.delete(0, output_.length() - output_limit);
                    }
                }
            }
        });
        process_.startNotify();
    }

    boolean IsAlive() {
        return process_.getProcess().isAlive();
    }

    BufferedImage Render(HuxerUIPreviewSize size, boolean dark, long session, ProgressIndicator indicator) throws IOException {
        indicator.checkCanceled();
        Files.deleteIfExists(frame_);
        var input = process_.getProcess().getOutputStream();
        String request = size.width() + " " + size.height() + " " + (dark ? 1 : 0) + " " + session + "\n";
        try {
            input.write(request.getBytes(StandardCharsets.US_ASCII));
            input.flush();
        } catch (IOException error) {
            throw Failure("Could not send a preview request.", error);
        }

        long deadline = System.nanoTime() + Duration.ofSeconds(15).toNanos();
        while (!Files.isRegularFile(frame_)) {
            indicator.checkCanceled();
            if (process_.waitFor(20)) {
                throw Failure("The preview process exited with code " + process_.getExitCode() + ".", null);
            }
            if (System.nanoTime() >= deadline) {
                throw Failure("The preview took too long to render.", null);
            }
        }
        BufferedImage image = ImageIO.read(frame_.toFile());
        indicator.checkCanceled();
        if (image == null || image.getWidth() != size.width() || image.getHeight() != size.height()) {
            throw Failure("The preview process produced an invalid frame.", null);
        }
        return image;
    }

    private IOException Failure(String message, IOException cause) {
        return new IOException((message + "\n" + output_).strip(), cause);
    }

    @Override
    public void close() {
        try {
            process_.getProcess().getOutputStream().close();
        } catch (IOException ignored) {
            // The renderer may have already closed the pipe.
        }
        if (!process_.waitFor(1000)) {
            process_.killProcess();
            process_.waitFor(2000);
        }
    }
}
