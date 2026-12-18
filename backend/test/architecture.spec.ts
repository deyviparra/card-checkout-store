import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * Hexagonal dependency rule: infrastructure → application → domain, never the other way.
 * The domain may only import other domain files, so it stays free of NestJS, TypeORM and HTTP.
 */
const srcDir = resolve('src');
const domainDir = join(srcDir, 'domain');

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

describe('architecture', () => {
  const files = sourceFiles(domainDir);

  it('finds the domain files', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((file) => [relative(srcDir, file), file]))(
    '%s only imports the domain',
    (_name, file) => {
      const outside = importsOf(file).filter((specifier) => {
        if (!specifier.startsWith('.')) return true; // a package such as @nestjs/common or typeorm
        const target = resolve(dirname(file), specifier);
        return !target.startsWith(domainDir);
      });
      expect(outside).toEqual([]);
    },
  );
});
