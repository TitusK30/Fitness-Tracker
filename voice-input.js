// Talk to the Agent: a mic button fills the box as you speak and sends when you stop.
// Uses the browser's own speech recognition (Safari on iPhone: webkitSpeechRecognition).
const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = Boolean(SpeechRecognitionClass);

let recognition = null;
export const isListening = () => Boolean(recognition);

export function stopListening() { recognition?.abort(); }

// onWords(text, isFinal) fires as words arrive; onEnd() when listening stops for any reason.
export function startListening(onWords, onEnd) {
  recognition = new SpeechRecognitionClass();
  recognition.lang = navigator.language || "en-US";
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.onresult = (event) => {
    const heard = [...event.results].map((result) => result[0].transcript).join(" ").trim();
    onWords(heard, event.results[event.results.length - 1].isFinal);
  };
  const finish = () => { recognition = null; onEnd(); };
  recognition.onerror = finish;
  recognition.onend = finish;
  recognition.start();
}
