const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_FASTAPI_BASE_URL ||
  'http://localhost:8000'
).replace(/\/+$/, '');

export async function analyzeAudioSegment(audioBlob, privatePhrases, signal) {
  const formData = new FormData();
  formData.append('file', audioBlob, 'voice-segment.webm');
  formData.append('phrases', JSON.stringify(
    privatePhrases
      .filter((item) => item.enabled && item.phrase?.trim())
      .map(({ id, phrase }) => ({ id, phrase }))
  ));

  const response = await fetch(`${API_BASE_URL}/api/audio/analyze`, {
    method: 'POST',
    body: formData,
    signal
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || `Audio analysis failed (${response.status}).`);
  }
  return data;
}

export async function checkBackendHealth(signal) {
  const response = await fetch(`${API_BASE_URL}/api/health`, { signal });
  if (!response.ok) throw new Error('Audio analysis service is unavailable.');
  return response.json();
}
