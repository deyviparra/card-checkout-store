import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * Hexagonal dependency rule: infrastructure → application → domain, never the other way.
 * - The domain only imports the domain: no NestJS, TypeORM or HTTP.
 * - The application only imports the domain and itself: it talks to the outside through ports.
 */
const srcDir = resolve('src');
const domainDir = join(srcDir, 'domain');
const applicationDir = join(srcDir, 'application');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
      ? [path]
      : [];
  });
}

function importsOf(file: string): string[] {
  const code = readFileSync(file, 'utf8');
  return [
    ...code.matchAll(
      /^\s*(?:import|export)\b[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm,
    ),
  ].map((match) => match[1]);
}

/** Imports of `file` that point to a package or to a folder outside `allowedDirs`. */
function forbiddenImports(file: string, allowedDirs: string[]): string[] {
  return importsOf(file).filter((specifier) => {
    if (!specifier.startsWith('.')) return true; // a package such as @nestjs/common or typeorm
    const target = resolve(dirname(file), specifier);
    return !allowedDirs.some((dir) => target.startsWith(dir));
  });
}

const cases = (dir: string) =>
  sourceFiles(dir).map((file) => [relative(srcDir, file), file]);

describe('architecture', () => {
  it('finds the files of each layer', () => {
    expect(sourceFiles(domainDir).length).toBeGreaterThan(0);
    expect(sourceFiles(applicationDir).length).toBeGreaterThan(0);
  });

  it.each(cases(domainDir))('%s only imports the domain', (_name, file) => {
    expect(forbiddenImports(file, [domainDir])).toEqual([]);
  });

  it.each(cases(applicationDir))(
    '%s only imports the application and the domain',
    (_name, file) => {
      expect(forbiddenImports(file, [applicationDir, domainDir])).toEqual([]);
    },
  );
});
