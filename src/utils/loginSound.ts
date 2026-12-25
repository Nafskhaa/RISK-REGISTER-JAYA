const LOGIN_NOTIFICATION_SOUND_URL = '/assets/aistudio/soft_piano_chime_9724fbec.wav';

let sharedAudio: HTMLAudioElement | null = null;
let pendingLoginChime = false;
let audioUnlocked = false;

function getSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudio) {
    sharedAudio = new Audio(LOGIN_NOTIFICATION_SOUND_URL);
    sharedAudio.preload = 'auto';
    sharedAudio.volume = 0.85;
  }
  return sharedAudio;
}

/**
 * Called synchronously inside the user's login click/submit gesture.
 * Marks that a fresh login is in progress and silently unlocks the HTMLAudioElement
 * so browsers (Chrome, Safari, iOS/Android) permit playback once auth finishes.
 */
export function primeLoginSound(): void {
  pendingLoginChime = true;
  const audio = getSharedAudio();
  if (!audio || audioUnlocked) return;

  try {
    audio.muted = true;
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = false;
          audioUnlocked = true;
        })
        .catch(() => {
          audio.muted = false;
        });
    } else {
      audio.pause();
      audio.currentTime = 0;
      audio.muted = false;
      audioUnlocked = true;
    }
  } catch {
    audio.muted = false;
  }
}

/**
 * Cancels the pending login chime if authentication fails or is cancelled.
 */
export function cancelPendingLoginSound(): void {
  pendingLoginChime = false;
}

/**
 * Plays the login notification chime once when a user completes sign-in.
 */
export function consumeAndPlayLoginSound(): void {
  if (!pendingLoginChime) return;
  pendingLoginChime = false;

  const audio = getSharedAudio();
  if (!audio) return;

  try {
    audio.pause();
    audio.muted = false;
    audio.volume = 0.85;
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Fallback fresh instance in case the primed element was interrupted
        try {
          const fallback = new Audio(LOGIN_NOTIFICATION_SOUND_URL);
          fallback.volume = 0.85;
          void fallback.play().catch(() => {
            // Silently ignore if browser blocks autoplay
          });
        } catch {
          // Ignore playback errors
        }
      });
    }
  } catch {
    // Ignore playback errors
  }
}
