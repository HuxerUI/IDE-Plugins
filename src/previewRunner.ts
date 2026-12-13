import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { PreviewProgram } from './previewBuild';

export interface Frame {
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  pixels: ArrayBuffer;
}

// The header carries the bitmap and logical viewport dimensions of the same frame.
class FrameReader {
  private readonly header = Buffer.alloc(16);
  private buffer = this.header;
  private offset = 0;

  read(chunk: Buffer, publish: (frame: Frame) => void): void {
    while (chunk.length) {
      const copied = chunk.copy(this.buffer, this.offset);
      this.offset += copied;
      chunk = chunk.subarray(copied);
      if (this.offset < this.buffer.length) return;
      this.offset = 0;
      const width = this.header.readUInt32LE(0);
      const height = this.header.readUInt32LE(4);
      if (this.buffer === this.header) {
        if (!width || !height || width * height > 8 * 1024 * 1024) {
          throw new Error('Invalid Live Preview frame dimensions.');
        }
        this.buffer = Buffer.from(new ArrayBuffer(width * height * 4));
      } else {
        publish({ width, height, viewportWidth: this.header.readUInt32LE(8),
          viewportHeight: this.header.readUInt32LE(12), pixels: this.buffer.buffer });
        this.buffer = this.header;
      }
    }
  }
}

export class PreviewRunner {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly closed: Promise<void>;
  private stopping = false;
  readonly firstFrame: Promise<Frame>;

  constructor(program: PreviewProgram, size: string, onFrame: (frame: Frame) => void,
              onFailure: (error: Error) => void, log: (line: string) => void) {
    const child = this.child = spawn(program.executable, [], {
      cwd: program.directory, env: program.env, windowsHide: true,
    });
    this.closed = new Promise<void>(resolve => child.once('close', () => resolve()))
      .then(() => program.dispose()).catch(error => log('Preview cleanup failed: ' + error + '\n'));
    this.firstFrame = new Promise((resolve, reject) => {
      const reader = new FrameReader();
      let started = false;
      const fail = (error: Error) => {
        if (!started) reject(error);
        else if (!this.stopping) onFailure(error);
        void this.stop();
      };
      const timeout = setTimeout(() => fail(new Error('Timed out waiting for the first preview frame.')), 30_000);
      child.on('error', fail);
      child.stdin.on('error', fail);
      child.stderr.setEncoding('utf8').on('data', line => log(line)).on('error', fail);
      child.stdout.on('error', fail).on('data', (chunk: Buffer) => {
        if (this.stopping) return;
        try {
          reader.read(chunk, frame => {
            if (started) return onFrame(frame);
            clearTimeout(timeout);
            started = true;
            resolve(frame);
          });
        } catch (error) {
          fail(error as Error);
        }
      });
      child.once('close', (code, signal) => {
        clearTimeout(timeout);
        fail(new Error('Live Preview exited (' + (signal ?? code) + '). See HuxerUI Live Preview in Output.'));
      });
      this.send(size);
    });
  }

  send(line: string): void {
    if (!this.stopping) this.child.stdin.write(line + '\n');
  }

  stop(): Promise<void> {
    if (!this.stopping) {
      this.stopping = true;
      this.child.stdin.end();
      const timer = setTimeout(() => this.child.kill('SIGKILL'), 2000);
      void this.closed.then(() => clearTimeout(timer));
    }
    return this.closed;
  }
}
