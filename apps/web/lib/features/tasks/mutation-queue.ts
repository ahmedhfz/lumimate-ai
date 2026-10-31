// Görev yazmalarının (tamamla/geri aç, kaydet, sil, geri yükle) sıra kuyruğu. İstekler sunucuya sırayla gider:
// "Geri al" gibi hızlı ikinci istek daima ilkinin ardından işlenir (iki HTTP isteğinin sunucuda sırası garanti değildir).

export type SerialQueue = {
  /** Kuyrukta bekleyen ya da süren iş var mı. */
  readonly busy: boolean;
  /**
   * `task` önceki iş bitince başlar (önceki başarısız olsa da). `idle`: bu iş bittiğinde kuyrukta başka iş kalmadı;
   * listeyi yeniden okumak gibi toparlayıcı adımlar yalnız o zaman yapılır.
   */
  run<T>(task: () => Promise<T>): Promise<{ value: T; idle: boolean }>;
};

const ignore = () => undefined;

export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve();
  let pending = 0;

  return {
    get busy() {
      return pending > 0;
    },
    async run<T>(task: () => Promise<T>) {
      pending += 1;
      const current = tail.then(task);
      tail = current.then(ignore, ignore);
      let value: T;
      try {
        value = await current;
      } finally {
        pending -= 1;
      }
      return { value, idle: pending === 0 };
    },
  };
}
