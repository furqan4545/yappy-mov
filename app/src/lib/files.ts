// Small JSON files in the app's own folder. Reads are instant, so the first frame already knows everything.
import { Directory, File, Paths } from "expo-file-system";

const folder = new Directory(Paths.document, "yapperboard");
const ensure = (d: Directory) => {
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
};

/** Where one video keeps its recording, photos and finished film. */
export const videoFolder = (id: string): Directory => ensure(new Directory(ensure(folder), id));

export function readJson<T>(name: string, fallback: T): T {
  // The second one is only there when the phone died in the middle of a save.
  for (const n of [name, `${name}.next`]) {
    try {
      const f = new File(ensure(folder), n);
      if (f.exists) return JSON.parse(f.textSync()) as T;
    } catch {}
  }
  return fallback;
}

/** Written next to the old file and then swapped, so a crash never leaves half a file. */
export function writeJson(name: string, value: unknown): void {
  const dir = ensure(folder);
  const next = new File(dir, `${name}.next`);
  if (next.exists) next.delete();
  next.create();
  // Not write(): that one finishes later, and the swap below would put an empty file in place.
  next.writeSync(JSON.stringify(value));
  next.moveSync(new File(dir, name), { overwrite: true });
}
