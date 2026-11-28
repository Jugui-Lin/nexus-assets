import {matchFolderAddress} from './folder-address.js';

const ratingPrefix = 'nexus-file-material-rating:';
const validRating = value => Number.isInteger(value) && value >= 0 && value <= 5;

export function fileMaterialPathKey(path) {
  if (typeof path !== 'string') return '';
  const normalized = matchFolderAddress(path,[])?.path;
  if (!normalized) return '';
  return /^(?:[a-z]:|\\\\)/i.test(normalized)
    ? normalized.replaceAll('\\','/').replace(/\/+$/,'').toLowerCase()
    : normalized;
}

export function initFileMaterialRatings(storage = globalThis.localStorage) {
  const updates = new EventTarget();

  function read(key) {
    try {
      const entry = JSON.parse(storage.getItem(key));
      if (validRating(entry?.rating) && entry.rating && ratingPrefix + fileMaterialPathKey(entry.path) === key)
        return entry;
    } catch {
      return undefined;
    }
  }

  return {
    get(path) {
      const key = fileMaterialPathKey(path);
      return key ? read(ratingPrefix + key)?.rating || 0 : 0;
    },
    set(path,rating) {
      const key = fileMaterialPathKey(path);
      if (!key || !validRating(rating)) throw Error('请选择 0 到 5 星评分。');
      const storageKey = ratingPrefix + key;
      if ((read(storageKey)?.rating || 0) === rating) return false;
      if (rating) storage.setItem(storageKey,JSON.stringify({path,rating}));
      else storage.removeItem(storageKey);
      updates.dispatchEvent(new Event('change'));
      return true;
    },
    entries() {
      const entries = [];
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (!key?.startsWith(ratingPrefix)) continue;
        const current = read(key);
        if (current) entries.push(current);
      }
      return entries;
    },
    subscribe(listener) {
      const changed = () => listener();
      const changedInAnotherWindow = event => {
        if (event.storageArea === storage && (event.key === null || event.key.startsWith(ratingPrefix))) changed();
      };
      updates.addEventListener('change',changed);
      globalThis.addEventListener?.('storage',changedInAnotherWindow);
      return () => {
        updates.removeEventListener('change',changed);
        globalThis.removeEventListener?.('storage',changedInAnotherWindow);
      };
    },
  };
}
