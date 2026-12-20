// Audio cues: queued dings (1/2/3) and the ring (ported from v1).

let dingQueue = [];
let isDinging = false;

function processDingQueue() {
  if (dingQueue.length === 0) {
    isDinging = false;
    return;
  }
  isDinging = true;
  const n = dingQueue.shift();
  for (let i = 0; i < n; i++) {
    setTimeout(() => {
      try {
        new Audio("ding.mp3").play()?.catch?.(() => {});
      } catch {}
    }, i * 300);
  }
  setTimeout(processDingQueue, n * 300 + 1500);
}

export function ding(n) {
  dingQueue.push(n);
  if (!isDinging) processDingQueue();
}

export function ring() {
  try {
    new Audio("ring.mp3").play()?.catch?.(() => {});
  } catch {}
}
