import { makeThumbnail } from './photos.js';

const MAX_BACKUP_BYTES = 250 * 1024 * 1024;
const MAX_RECORDS = 10000;
const MAX_PHOTO_DATA_URL = 20 * 1024 * 1024;
const JPEG_DATA_URL = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const encode = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

export async function exportBackup(records, draft) {
  const pack = async (record) => ({
    ...record,
    photos: await Promise.all((record.photos || []).map(async (p) => ({ id: p.id, image: await encode(p.image) }))),
  });
  const payload = {
    app: 'cafe-hanjan',
    version: 1,
    exportedAt: new Date().toISOString(),
    records: await Promise.all(records.map(pack)),
    draft: draft ? await pack(draft) : null,
  };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

function isValidRecord(r, isDraft) {
  return (
    r &&
    typeof r.id === 'string' && r.id.length <= 100 &&
    typeof r.cafe === 'string' && r.cafe.length <= 200 && (isDraft || r.cafe.trim() !== '') &&
    typeof r.note === 'string' && r.note.length <= 20000 &&
    typeof r.menu === 'string' && r.menu.length <= 500 &&
    ((isDraft && r.date === '') || DATE.test(r.date)) &&
    Number.isFinite(Date.parse(r.updatedAt)) &&
    Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5 &&
    // `revisit` was added later: older backups simply don't have it.
    (r.revisit === undefined || typeof r.revisit === 'boolean') &&
    Array.isArray(r.photos) && r.photos.length <= 10
  );
}

async function unpackPhoto(p) {
  if (typeof p?.id !== 'string' || typeof p.image !== 'string' || p.image.length > MAX_PHOTO_DATA_URL || !JPEG_DATA_URL.test(p.image)) {
    throw new Error('백업 사진 형식이 올바르지 않습니다.');
  }
  const bytes = Uint8Array.from(atob(p.image.split(',')[1]), (c) => c.charCodeAt(0));
  const image = new Blob([bytes], { type: 'image/jpeg' });
  return { id: p.id, image, thumbnail: await makeThumbnail(image) };
}

async function unpackRecord(r, isDraft = false) {
  if (!isValidRecord(r, isDraft)) throw new Error('백업 기록 형식이 올바르지 않습니다.');
  const photos = [];
  for (const p of r.photos) photos.push(await unpackPhoto(p));
  return {
    id: r.id,
    cafe: r.cafe,
    menu: r.menu,
    note: r.note,
    date: r.date,
    rating: r.rating,
    revisit: r.revisit === true,
    updatedAt: new Date(r.updatedAt).toISOString(),
    photos,
  };
}

export async function parseBackup(file) {
  if (file.size > MAX_BACKUP_BYTES) throw new Error('백업 파일은 250MB 이하만 가져올 수 있습니다.');
  let backup;
  try {
    backup = JSON.parse(await file.text());
  } catch {
    throw new Error('올바른 JSON 백업 파일이 아닙니다.');
  }
  if (backup?.app !== 'cafe-hanjan' || backup.version !== 1 || !Array.isArray(backup.records) || backup.records.length > MAX_RECORDS) {
    throw new Error('지원하지 않는 백업 파일입니다.');
  }
  return {
    records: await Promise.all(backup.records.map((r) => unpackRecord(r))),
    draft: backup.draft ? await unpackRecord(backup.draft, true) : null,
  };
}
