import { Language, Node, Parser } from '@vscode/tree-sitter-wasm';

export interface PreviewFunction {
  name: string;
  signature: string;
  start: number;
  end: number;
  offset: number;
  view: boolean;
  call: string;
  needsInput: boolean;
}

export interface PreviewTarget {
  file: string;
  fn: PreviewFunction;
  customCall?: string;
}

export const previewFile = /\.(?:cpp|cc|cxx|c\+\+|h|hh|hpp|hxx|inl|ipp|mm)$/i;

let parser: Promise<Parser> | undefined;

async function createParser(): Promise<Parser> {
  await Parser.init();
  const language = await Language.load(require.resolve('@vscode/tree-sitter-wasm/wasm/tree-sitter-cpp.wasm'));
  return new Parser().setLanguage(language);
}

const samples = new Map([
  ['bool', 'false'], ['int', '1'], ['float', '1.0F'], ['double', '1.0'], ['long double', '1.0L'],
  ['char', "'A'"], ['wchar_t', "L'A'"], ['char8_t', "u8'A'"], ['char16_t', "u'A'"], ['char32_t', "U'A'"],
]);

function sample(parameter: Node): string | undefined {
  const type = parameter.childForFieldName('type');
  if (!type) return;
  const name = type.text.replace(/\s+/g, ' ');
  const decl = parameter.childForFieldName('declarator');
  if (decl && decl.type !== 'identifier') {
    const constant = parameter.namedChildren.some(node => node?.type === 'type_qualifier' && node.text === 'const');
    if (constant && name === 'char' && /^(?:abstract_)?pointer_declarator$/.test(decl.type) &&
        !decl.text.includes('**')) return '"Sample"';
    if (!/^(?:abstract_)?reference_declarator$/.test(decl.type) || (!constant && !decl.text.startsWith('&&'))) return;
  }
  if (/^(?:::)?std::string(?:_view)?$/.test(name)) return name + '{"Sample"}';
  if (/^(?:::)?std::optional</.test(name)) return name + '{}';
  if (type.type === 'sized_type_specifier' && name !== 'long double' ||
      /^(?:::)?(?:std::)?(?:u?int(?:8|16|32|64)_t|size_t|ptrdiff_t)$/.test(name)) return 'static_cast<' + name + '>(1)';
  return samples.get(name);
}

function describe(node: Node, scope: string, member: boolean): PreviewFunction | undefined {
  const decl = node.childForFieldName('declarator');
  if (decl?.type !== 'function_declarator' || !node.childForFieldName('body')) return;
  const id = decl.childForFieldName('declarator');
  const params = decl.childForFieldName('parameters');
  const trailing = decl.namedChildren.find(child => child?.type === 'trailing_return_type')?.firstNamedChild;
  const type = (trailing ?? node).childForFieldName('type');
  if (!id || !params || !type || type.type === 'primitive_type' || trailing?.childForFieldName('declarator')) return;
  const spelling = id.text.replace(/\s+/g, '');
  if (!/^(?:::)?[\p{L}_][\p{L}\p{N}_]*(?:::[\p{L}_][\p{L}\p{N}_]*)*$/u.test(spelling)) return;
  const name = spelling.startsWith('::') ? spelling : scope + spelling;
  if (name === '::main') return;
  let needsInput = member && !node.namedChildren.some(child => child?.type === 'storage_class_specifier' && child.text === 'static');
  const args: string[] = [];
  for (const param of params.namedChildren) {
    if (!param || param.type === 'comment' || param.type === 'optional_parameter_declaration' || param.text.trim() === 'void') continue;
    const value = sample(param);
    if (!value) needsInput = true;
    args.push(value ?? '/* ' + param.text.replace(/\s+/g, ' ').replaceAll('*/', '') + ' */');
  }
  const offset = id.endIndex - spelling.split('::').at(-1)!.length;
  return { name, signature: params.text.replace(/\s+/g, ' '), start: node.startIndex, end: node.endIndex,
    offset, view: /(?:^|::)View$/.test(type.text.replace(/\s+/g, '')),
    call: name + '(' + args.join(', ') + ')', needsInput };
}

const containers = new Set(['translation_unit', 'declaration_list', 'field_declaration_list', 'template_declaration',
  'linkage_specification', 'preproc_if', 'preproc_ifdef', 'preproc_elif', 'preproc_elifdef', 'preproc_else']);

export async function previewFunctions(text: string): Promise<PreviewFunction[]> {
  const cpp = await (parser ??= createParser());
  const tree = cpp.parse(text);
  if (!tree) return [];
  const functions: PreviewFunction[] = [];
  function visit(node: Node, scope: string, member: boolean) {
    if (node.type === 'function_definition') {
      const fn = describe(node, scope, member);
      if (fn) functions.push(fn);
    } else if (['namespace_definition', 'class_specifier', 'struct_specifier'].includes(node.type)) {
      const name = node.childForFieldName('name')?.text.replace(/\s+/g, '');
      const body = node.childForFieldName('body');
      if (body) visit(body, name ? scope + name + '::' : scope, member || node.type !== 'namespace_definition');
    } else if (containers.has(node.type)) {
      for (const child of node.namedChildren) if (child) visit(child, scope, member);
    }
  }
  try {
    visit(tree.rootNode, '::', false);
    return functions;
  } finally {
    tree.delete();
  }
}

export function matchFunction(functions: PreviewFunction[], fn: PreviewFunction): PreviewFunction | undefined {
  const named = functions.filter(item => item.name === fn.name);
  const same = named.filter(item => item.signature === fn.signature);
  return same.find(item => item.offset === fn.offset) ?? (same.length === 1 ? same[0] : named.length === 1 ? named[0] : undefined);
}
