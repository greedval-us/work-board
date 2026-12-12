import { lstatSync } from 'node:fs';
import { ValidationError } from '../../shared/errors.js';
import { writeAtomicFile } from '../files/atomicFile.js';
import { openSavedFile } from '../files/openSavedFile.js';

export async function saveExportFile(
  { dialog, getWindow, openPath, assertUnlocked = () => {} },
  { title, defaultName, fileType, extension, createContents, getDatabasePaths, assertGeneration },
) {
  const suffix = `.${extension}`;
  const result = await dialog.showSaveDialog(getWindow(), {
    title, defaultPath: defaultName + suffix,
    filters: [{ name: fileType, extensions: [extension] }],
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  });
  assertUnlocked();
  if (result.canceled || !result.filePath) return { cancelled: true };
  assertGeneration?.();

  const selected = result.filePath.toLowerCase().endsWith(suffix) ? result.filePath : result.filePath + suffix;
  // The native dialog only confirms the exact path it returned.
  const exists = () => Boolean(lstatSync(selected, { throwIfNoEntry: false }));
  const existed = exists();
  if (existed && selected !== result.filePath) {
    const { response } = await dialog.showMessageBox(getWindow(), {
      type: 'warning', message: 'Файл с таким именем уже существует. Заменить его?', detail: selected,
      buttons: ['Отмена', 'Заменить'], cancelId: 0, defaultId: 0, noLink: true,
    });
    assertUnlocked();
    if (response !== 1) return { cancelled: true };
    assertGeneration?.();
  }
  const contents = await createContents();
  const filePath = await writeAtomicFile(selected, contents, {
    getDatabasePaths,
    assertCurrent() {
      assertUnlocked();
      assertGeneration?.();
      if (!existed && exists()) {
        throw new ValidationError('Файл с таким именем появился во время выгрузки. Выберите имя ещё раз.');
      }
    },
  });
  const opened = await openSavedFile(filePath, openPath);
  return { cancelled: false, filePath, opened };
}
