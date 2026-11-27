export class QueueFullError extends Error {
  constructor() {
    super('A fila de mídia está cheia. Tente novamente em alguns instantes.');
    this.name = 'QueueFullError';
  }
}

export class WorkQueue {
  #concurrency;
  #maxPending;
  #active = 0;
  #pending = [];

  constructor(concurrency, maxPending) {
    this.#concurrency = concurrency;
    this.#maxPending = maxPending;
  }

  get size() {
    return this.#active + this.#pending.length;
  }

  add(task) {
    if (this.#active >= this.#concurrency && this.#pending.length >= this.#maxPending) {
      return Promise.reject(new QueueFullError());
    }
    return new Promise((resolve, reject) => {
      this.#pending.push({ task, resolve, reject });
      this.#drain();
    });
  }

  #drain() {
    while (this.#active < this.#concurrency && this.#pending.length > 0) {
      const job = this.#pending.shift();
      this.#active += 1;
      Promise.resolve()
        .then(job.task)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.#active -= 1;
          this.#drain();
        });
    }
  }
}
