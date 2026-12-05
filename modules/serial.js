// 비동기 그리기가 겹치면 화면에 같은 줄이 두 번 그려질 수 있어서, 한 번에 하나씩 차례로 그리게 한다.
export function serial(fn) {
  let queue = Promise.resolve();
  return (...args) => {
    queue = queue.then(() => fn(...args)).catch((err) => console.warn('[Ok87] 그리기 오류:', err));
    return queue;
  };
}
