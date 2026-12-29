import { comparePlaces } from './diff.js';

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ id: data.id, result: comparePlaces(new Uint8Array(data.before), new Uint8Array(data.after)) });
  } catch (e) {
    self.postMessage({ id: data.id, error: e.code ?? 'unknown' });
  }
};
