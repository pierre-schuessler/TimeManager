// Pure duration formatting/parsing (ported from the v1 monolith).

export function formatDuration(ms) {
  const output = ms < 0 ? "-" : "";
  const totalSeconds = Math.floor(Math.abs(ms) / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const formattedTime = `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  return days > 0 ? output + `${days.toString().padStart(2, "0")}:${formattedTime}` : output + formattedTime;
}

export function formatDurationInput(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const units = [
    ["h", Math.floor(seconds / 3600)],
    ["min", Math.floor((seconds % 3600) / 60)],
    ["s", seconds % 60],
  ];
  const formatted = units.filter(([, value]) => value > 0).map(([unit, value]) => `${value}${unit}`);
  return formatted.length ? formatted.join(" ") : "0s";
}

export function parseDurationInput(value) {
  const text = String(value ?? "").trim();
  if (!text) return 0;

  const match = text.match(/^\s*(?:(\d*)\s*h)?\s*(?:(\d*)\s*(?:min|mi|m))?\s*(?:(\d*)\s*s)?\s*(\d+)?\s*$/i);
  if (!match || match.slice(1).every((part) => part === undefined)) return null;

  const [, hourPart, minutePart, secondPart, trailingNumber] = match;
  const hours = hourPart || "0";
  let minutes = minutePart || "0";
  let seconds = secondPart || "0";
  if (trailingNumber !== undefined) {
    if (secondPart !== undefined) return null;
    if (minutePart !== undefined) seconds = trailingNumber;
    else minutes = trailingNumber;
  }
  const durationSeconds = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  return Number.isSafeInteger(durationSeconds) ? durationSeconds : null;
}

export function isDurationInputPrefix(value) {
  return /^\s*(?:(?:(\d*)\s*h)?\s*(?:(\d*)\s*(?:min|mi|m))?\s*(?:(\d*)\s*s)?|(?:(\d*)\s*h)?\s*(?:(\d*)\s*(?:min|mi|m))?\s*\d+)\s*$/i.test(value);
}

export function isValidDurationInput(value) {
  return isDurationInputPrefix(value) && parseDurationInput(value) !== null;
}

export function attachDurationInputGuards(container) {
  container.querySelectorAll(".duration-input").forEach((input) => {
    const wouldBeValue = (insertedText) => {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      return input.value.slice(0, start) + insertedText + input.value.slice(end);
    };

    input.addEventListener("beforeinput", (event) => {
      if (!String(event.inputType || "").startsWith("insert") || event.data === null) return;
      if (!isValidDurationInput(wouldBeValue(event.data))) event.preventDefault();
    });

    input.addEventListener("paste", (event) => {
      const insertedText = event.clipboardData?.getData("text") ?? "";
      if (!isValidDurationInput(wouldBeValue(insertedText))) event.preventDefault();
    });

    let lastValidValue = input.value;
    input.addEventListener("input", () => {
      if (isValidDurationInput(input.value)) {
        lastValidValue = input.value;
      } else {
        input.value = lastValidValue;
        if (typeof input.setSelectionRange === "function") {
          input.setSelectionRange(input.value.length, input.value.length);
        }
      }
    });
    input.addEventListener("blur", () => {
      const seconds = parseDurationInput(input.value);
      if (seconds === null) return;
      input.value = formatDurationInput(seconds);
      if (typeof input.setCustomValidity === "function") input.setCustomValidity("");
      lastValidValue = input.value;
    });
  });
}

export function readDurationInput(input) {
  if (!input) return null;
  const seconds = parseDurationInput(input.value);
  if (seconds === null) {
    if (typeof input.setCustomValidity === "function") {
      input.setCustomValidity("Enter a duration like 45min, 1h 30min, or 1h 30min 15s.");
    }
    if (typeof input.reportValidity === "function") input.reportValidity();
    return null;
  }
  if (typeof input.setCustomValidity === "function") input.setCustomValidity("");
  return seconds;
}
