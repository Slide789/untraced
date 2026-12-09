// A small worker pool. Each worker handles one job at a time; jobs wait in a
// FIFO queue. Keeping heavy work off the main thread is what keeps the page
// responsive while dozens of images are converted.

export class WorkerPool {
  /**
   * @param {URL|string} url module worker script
   * @param {number} size number of workers
   */
  constructor(url, size) {
    this.url = url;
    this.size = size;
    this.idle = [];
    this.all = [];
    this.queue = [];
    this.nextId = 1;
  }

  spawn() {
    const worker = new Worker(this.url, { type: 'module' });
    this.all.push(worker);
    return worker;
  }

  /**
   * Queues a job.
   * @param {string} type job type ("inspect", "preview", "process")
   * @param {object} payload
   * @param {{onProgress?: (v: number) => void, signal?: {cancelled: boolean}, transfer?: Transferable[]}} [options]
   */
  run(type, payload, options = {}) {
    return new Promise((resolve, reject) => {
      this.queue.push({ type, payload, options, resolve, reject });
      this.pump();
    });
  }

  pump() {
    while (this.queue.length) {
      let worker = this.idle.pop();
      if (!worker && this.all.length < this.size) worker = this.spawn();
      if (!worker) return;
      const job = this.queue.shift();
      if (job.options.signal?.cancelled) {
        this.idle.push(worker);
        job.reject(new DOMException('Cancelled', 'AbortError'));
        continue;
      }
      this.execute(worker, job);
    }
  }

  execute(worker, job) {
    const id = this.nextId++;
    const done = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      this.idle.push(worker);
      this.pump();
    };
    const onMessage = (event) => {
      const msg = event.data;
      if (msg.id !== id) return;
      if ('progress' in msg) {
        job.options.onProgress?.(msg.progress);
        return;
      }
      done();
      if (msg.error) job.reject(new Error(msg.error));
      else job.resolve(msg.result);
    };
    const onError = (event) => {
      event.preventDefault?.();
      // A crashed worker (e.g. out of memory) is replaced by a fresh one.
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      worker.terminate();
      this.all = this.all.filter((w) => w !== worker);
      job.reject(new Error(event.message || 'Worker crashed'));
      this.pump();
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ id, type: job.type, payload: job.payload }, job.options.transfer || []);
  }
}

/** Default pool size: leave one core for the page, use at most three. */
export function defaultPoolSize() {
  const cores = navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(3, cores - 1));
}
