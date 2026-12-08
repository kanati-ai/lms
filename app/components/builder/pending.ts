/**
 * Files chosen on the start screen's "Import a course", held while the new course is made and the builder opens.
 * The Outline takes them from here and uploads them. They live only in this page's memory: a reload drops them,
 * and the Outline then simply asks for the files again.
 */
let files: File[] = [];
export const holdFiles = (list: File[]) => {
  files = list;
};
export function takeFiles(): File[] {
  const list = files;
  files = [];
  return list;
}
