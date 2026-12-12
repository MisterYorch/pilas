export function datosProhibidos(files) {
  return files.filter((file) => /\.(xlsx?|pdf|csv)$/i.test(file) && !file.startsWith('fixtures/sinteticos/'));
}
