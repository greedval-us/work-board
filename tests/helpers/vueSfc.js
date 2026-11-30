import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileScript, parse } from '@vue/compiler-sfc';

export function moduleSourceUrl(source) {
  return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

function compileSfcModule(component, options) {
  const filename = fileURLToPath(component);
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename });
  const compiled = compileScript(descriptor, { id: options.id, inlineTemplate: true }).content;
  const source = options.transform ? options.transform(compiled, component) : compiled;
  const code = source.replace(/from\s+(['"])([^'"]+)\1/g, (_match, quote, specifier) => {
    let resolved = options.resolveImport?.(specifier, component);
    if (resolved === undefined) {
      if (specifier.endsWith('.vue')) resolved = compileSfcModule(new URL(specifier, component), options);
      else resolved = specifier.startsWith('.') ? new URL(specifier, component).href : import.meta.resolve(specifier);
    }
    return `from ${quote}${resolved}${quote}`;
  });
  return moduleSourceUrl(code);
}

// Compile the shipped template and hooks. Replacements stay in each fixture;
// resolveImport returns undefined for normal imports, including child SFCs.
export async function loadSfc(component, options) {
  const { default: Component } = await import(compileSfcModule(component, options));
  return Component;
}
