import { ResourceKind } from './resources';
import { computeLineStarts, lineTextAt, offsetAt, Position, positionAt, Range } from '../core/util';

const attributePattern = /\[\[\s*(?:(huxerui)\s*::\s*)?([A-Za-z_]\w*)?$/;
const resourceReferencePattern = /\b((?:[A-Za-z_]\w*\s*::\s*)*)(images|raw|strings)\s*::\s*([A-Za-z_]\w*)/gd;
const resourceCompletionPattern = /\b(?:([A-Za-z_]\w*)\s*::\s*)?(images|strings|raw)\s*::\s*(\w*)$/;
const nonCodePattern = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|R"([^()\s\\]{0,16})\([\s\S]*?(?:\)\1"|$)|"(?:\\[\s\S]|[^"\\\r\n])*"?|\b\d[\w.']*|'(?:\\[\s\S]|[^'\\\r\n])*'?/g;

export interface AttributeCompletionResult {
  label: string;
  insertText: string;
  filterText: string;
  range: Range;
}

export interface ResourceReference {
  range: Range;
  fullText: string;
  namespace: string;
  kind: ResourceKind;
  identifier: string;
}

export interface ResourceCompletionContext {
  namespace?: string;
  kind: ResourceKind;
  typed: string;
  range: Range;
}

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

export const previewFilePattern = /\.(?:cpp|cc|cxx|c\+\+|h|hh|hpp|hxx|inl|ipp|mm)$/i;

export function isCodeOffset(text: string, offset: number): boolean {
  for (const match of text.matchAll(nonCodePattern)) {
    if (match.index > offset) break;
    if (match.index + match[0].length > offset) return false;
  }
  return true;
}

export function attributeCompletion(text: string, position: Position): AttributeCompletionResult | undefined {
  const lineStarts = computeLineStarts(text);
  const line = lineTextAt(text, position.line, lineStarts);
  const match = attributePattern.exec(line.slice(0, position.character));
  if (!match) return undefined;
  const typed = match[2] ?? '';
  const completion = match[1] ? 'composable' : 'huxerui::composable';
  const filter = completion.startsWith(typed) ? completion : 'composable';
  if (!filter.startsWith(typed)) return undefined;
  const attrOffset = offsetAt(text, { line: position.line, character: match.index }, lineStarts);
  if (!isCodeOffset(text, attrOffset)) return undefined;

  const suffix = line.slice(position.character);
  const replace = (match[1] ? /^\w*(?:\s*\]){0,2}/ : /^\w*(?:\s*::\s*\w*)?(?:\s*\]){0,2}/).exec(suffix)![0];
  return {
    label: '[[huxerui::composable]]',
    insertText: completion + ']]',
    filterText: filter,
    range: {
      start: { line: position.line, character: position.character - typed.length },
      end: { line: position.line, character: position.character + replace.length },
    },
  };
}

export function resourceCompletionContext(text: string, position: Position): ResourceCompletionContext | undefined {
  const lineStarts = computeLineStarts(text);
  const line = lineTextAt(text, position.line, lineStarts);
  const prefix = line.slice(0, position.character);
  const match = resourceCompletionPattern.exec(prefix);
  if (!match) return undefined;
  const cursorOffset = offsetAt(text, position, lineStarts);
  if (!isCodeOffset(text, cursorOffset)) return undefined;
  return {
    namespace: match[1] || undefined,
    kind: match[2] as ResourceKind,
    typed: match[3],
    range: {
      start: { line: position.line, character: position.character - match[3].length },
      end: { line: position.line, character: position.character },
    },
  };
}

export function resourceReferenceAt(text: string, position: Position): ResourceReference | undefined {
  const lineStarts = computeLineStarts(text);
  const line = lineTextAt(text, position.line, lineStarts);
  for (const match of line.matchAll(resourceReferencePattern)) {
    const [start, end] = match.indices![3];
    if (position.character >= start && position.character <= end) {
      const refOffset = offsetAt(text, { line: position.line, character: start }, lineStarts);
      if (!isCodeOffset(text, refOffset)) return undefined;
      return {
        range: {
          start: { line: position.line, character: start },
          end: { line: position.line, character: end },
        },
        fullText: match[0],
        namespace: match[1].replace(/\s/g, '').replace(/::$/, ''),
        kind: match[2] as ResourceKind,
        identifier: match[3],
      };
    }
  }
  return undefined;
}

export function findAllResourceReferences(text: string): ResourceReference[] {
  const lineStarts = computeLineStarts(text);
  const results: ResourceReference[] = [];
  const skip = text.matchAll(nonCodePattern);
  let ignored = skip.next().value;
  for (const match of text.matchAll(resourceReferencePattern)) {
    const [start, end] = match.indices![3];
    while (ignored && ignored.index + ignored[0].length <= start) {
      ignored = skip.next().value;
    }
    if (ignored && ignored.index <= start) continue;
    results.push({
      range: {
        start: positionAt(text, start, lineStarts),
        end: positionAt(text, end, lineStarts),
      },
      fullText: match[0],
      namespace: match[1].replace(/\s/g, '').replace(/::$/, ''),
      kind: match[2] as ResourceKind,
      identifier: match[3],
    });
  }
  return results;
}

// --- C++ View Function Discovery & Sample Call Generation ---

const primitiveSamples = new Map<string, string>([
  ['bool', 'false'],
  ['int', '1'],
  ['float', '1.0F'],
  ['double', '1.0'],
  ['long double', '1.0L'],
  ['char', "'A'"],
  ['wchar_t', "L'A'"],
  ['char8_t', "u8'A'"],
  ['char16_t', "u'A'"],
  ['char32_t', "U'A'"],
]);

const primitiveReturnTypes = new Set([
  'void', 'bool', 'char', 'wchar_t', 'char8_t', 'char16_t', 'char32_t',
  'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned',
]);

const controlKeywords = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'else', 'do', 'return', 'namespace', 'class', 'struct', 'union', 'enum',
]);

function blankNonCode(text: string): string {
  const chars = text.split('');
  const maskPattern = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|R"([^()\s\\]{0,16})\([\s\S]*?(?:\)\1"|$)|"(?:\\[\s\S]|[^"\\\r\n])*"?|'(?:\\[\s\S]|[^'\\\r\n])*'?/g;
  for (const match of text.matchAll(maskPattern)) {
    const start = match.index;
    const end = start + match[0].length;
    for (let i = start; i < end; i++) {
      if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
    }
  }
  // Mask preprocessor directive lines (including backslash continuations).
  const lines = chars.join('').split('\n');
  let inDirective = false;
  let cursor = 0;
  for (const line of lines) {
    const trimmed = line.trimStart();
    if (inDirective || trimmed.startsWith('#')) {
      for (let i = 0; i < line.length; i++) {
        if (chars[cursor + i] !== '\r') chars[cursor + i] = ' ';
      }
      inDirective = line.trimEnd().endsWith('\\');
    }
    cursor += line.length + 1;
  }
  return chars.join('');
}

function splitTopLevel(input: string, separator = ','): string[] {
  const parts: string[] = [];
  let depthParen = 0;
  let depthAngle = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '<') depthAngle++;
    else if (ch === '>') depthAngle = Math.max(0, depthAngle - 1);
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === separator && !depthParen && !depthAngle && !depthBrace && !depthBracket) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

function hasTopLevelEquals(param: string): boolean {
  let depthParen = 0;
  let depthAngle = 0;
  let depthBrace = 0;
  for (let i = 0; i < param.length; i++) {
    const ch = param[i];
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '<') depthAngle++;
    else if (ch === '>') depthAngle = Math.max(0, depthAngle - 1);
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === '=' && !depthParen && !depthAngle && !depthBrace) return true;
  }
  return false;
}

function sampleForParameter(rawParam: string): string | undefined {
  const normalized = rawParam
    .replace(/\[\[[\s\S]*?\]\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized || normalized === 'void' || normalized === '...') return undefined;

  // Strip trailing parameter identifier if present.
  let withoutName = normalized.replace(/\s+([A-Za-z_]\w*)$/, (whole, name: string) => {
    const typeOnlyTokens = new Set(['const', 'volatile', 'short', 'int', 'long', 'signed', 'unsigned', 'char', 'bool', 'float', 'double', 'auto']);
    if (typeOnlyTokens.has(name)) return whole;
    return '';
  }).trim();

  // Check for const char*
  if (/^(?:const\s+char|char\s+const)\s*\*$/.test(withoutName)) {
    return '"Sample"';
  }
  // Reject non-const pointers or double pointers
  if (withoutName.includes('*')) return undefined;

  const isConst = /\bconst\b/.test(withoutName);
  const isRvalueRef = /&&$/.test(withoutName);
  const isLvalueRef = !isRvalueRef && /&$/.test(withoutName);
  if (isLvalueRef && !isConst) return undefined;

  withoutName = withoutName
    .replace(/\b(?:const|volatile|constexpr|register)\b/g, ' ')
    .replace(/&&|&/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (/^(?:::)?std::string(?:_view)?$/.test(withoutName)) {
    return `${withoutName}{"Sample"}`;
  }
  if (/^(?:::)?std::optional</.test(withoutName)) {
    return `${withoutName}{}`;
  }
  const direct = primitiveSamples.get(withoutName);
  if (direct) return direct;

  if (/^(?:(?:un)?signed\s+)?(?:short|long(?:\s+long)?)(?:\s+int)?$/.test(withoutName) ||
      /^(?:un)?signed(?:\s+int)?$/.test(withoutName) ||
      /^(?:::)?(?:std::)?(?:u?int(?:8|16|32|64)_t|size_t|ptrdiff_t)$/.test(withoutName)) {
    return `static_cast<${withoutName}>(1)`;
  }
  return undefined;
}

function findMatchingDelimiter(masked: string, openIndex: number, openChar: string, closeChar: string): number {
  let depth = 0;
  for (let i = openIndex; i < masked.length; i++) {
    if (masked[i] === openChar) depth++;
    else if (masked[i] === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

interface ScopeEntry {
  kind: 'namespace' | 'type' | 'other';
  name?: string;
}

function parseHeaderBeforeParen(rawHeader: string): {
  name: string;
  nameOffsetInHeader: number;
  returnType: string;
  isStatic: boolean;
} | undefined {
  // Strip leading [[...]] attributes, template<...> headers, and specifiers.
  const trimmedEnd = rawHeader.replace(/\s+$/, '');
  const idMatch = /((?:::)?[A-Za-z_]\w*(?:\s*::\s*[A-Za-z_]\w*)*)$/.exec(trimmedEnd);
  if (!idMatch) return undefined;
  const rawName = idMatch[1];
  const compactName = rawName.replace(/\s+/g, '');
  const lastSegment = compactName.split('::').at(-1)!;
  if (controlKeywords.has(lastSegment)) return undefined;

  const prefix = trimmedEnd.slice(0, idMatch.index).trim();
  if (!prefix) return undefined;
  if (/\b(?:typedef|using|return|throw|new|delete)\b/.test(prefix)) return undefined;

  const isStatic = /\bstatic\b/.test(prefix);
  const cleanedReturn = prefix
    .replace(/\[\[[\s\S]*?\]\]/g, ' ')
    .replace(/\btemplate\s*<[\s\S]*?>/g, ' ')
    .replace(/\b(?:inline|static|constexpr|consteval|virtual|explicit|extern|friend|const|volatile|nodiscard)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanedReturn) return undefined;
  const lastNameOffset = idMatch.index + rawName.lastIndexOf(lastSegment);
  return {
    name: compactName,
    nameOffsetInHeader: lastNameOffset,
    returnType: cleanedReturn,
    isStatic,
  };
}

export function parsePreviewFunctions(text: string): PreviewFunction[] {
  const masked = blankNonCode(text);
  const scopes: ScopeEntry[] = [];
  const functions: PreviewFunction[] = [];

  const currentScopePrefix = () => {
    const parts = scopes
      .filter(scope => (scope.kind === 'namespace' || scope.kind === 'type') && scope.name)
      .map(scope => scope.name!);
    return parts.length ? '::' + parts.join('::') + '::' : '::';
  };
  const inMemberType = () => scopes.some(scope => scope.kind === 'type');

  let stmtStart = 0;
  let i = 0;
  while (i < masked.length) {
    const ch = masked[i];
    if (ch === ';') {
      stmtStart = i + 1;
      i++;
      continue;
    }
    if (ch === '}') {
      if (scopes.length) scopes.pop();
      stmtStart = i + 1;
      i++;
      continue;
    }
    if (ch === '{') {
      const headerMasked = masked.slice(stmtStart, i);
      const headerTrim = headerMasked.trim();

      // Namespace definition: namespace foo::bar { or anonymous namespace {
      const nsMatch = /\bnamespace(?:\s+([A-Za-z_]\w*(?:\s*::\s*[A-Za-z_]\w*)*))?\s*$/.exec(headerTrim);
      if (nsMatch) {
        scopes.push({ kind: 'namespace', name: nsMatch[1]?.replace(/\s+/g, '') });
        stmtStart = i + 1;
        i++;
        continue;
      }

      // Class / struct definition
      const typeMatch = /\b(?:class|struct)\s+(?:alignas\s*\([^)]*\)\s*)?(?:[A-Za-z_]\w*\s+)*?([A-Za-z_]\w*)(?:\s+final)?(?:\s*:[^{]*)?$/.exec(headerTrim);
      if (typeMatch && !headerTrim.includes('(')) {
        scopes.push({ kind: 'type', name: typeMatch[1] });
        stmtStart = i + 1;
        i++;
        continue;
      }

      // Linkage specification: extern "C" {
      if (/^extern\s*$/.test(headerTrim)) {
        scopes.push({ kind: 'other' });
        stmtStart = i + 1;
        i++;
        continue;
      }

      // Otherwise treat as a function body or block; skip to its matching '}'
      const bodyEnd = findMatchingDelimiter(masked, i, '{', '}');
      if (bodyEnd === -1) break;

      // Try to recognize a function definition in stmtStart..i
      const openParen = findFunctionParamParen(headerMasked);
      if (openParen !== -1) {
        const closeParen = findMatchingDelimiter(headerMasked, openParen, '(', ')');
        if (closeParen !== -1) {
          const beforeParenMasked = headerMasked.slice(0, openParen);
          const beforeParenRaw = text.slice(stmtStart, stmtStart + openParen);
          const afterParenMasked = headerMasked.slice(closeParen + 1).trim();
          const paramsRaw = text.slice(stmtStart + openParen, stmtStart + closeParen + 1);
          const paramsInnerMasked = headerMasked.slice(openParen + 1, closeParen);

          // Ensure afterParen only has qualifiers, noexcept, trailing return type, or ctor init (exclude ctor init)
          const hasValidSuffix = !afterParenMasked ||
            /^(?:(?:const|volatile|noexcept(?:\s*\([^)]*\))?|override|final|&|&&)\s*)*(?:->\s*[^:{]+)?$/.test(afterParenMasked);
          if (hasValidSuffix && !beforeParenMasked.trimStart().startsWith('template') || hasValidSuffix) {
            const parsed = parseHeaderBeforeParen(beforeParenRaw);
            if (parsed) {
              const trailingMatch = /->\s*([^:{]+)$/.exec(afterParenMasked);
              const effectiveReturn = (trailingMatch ? trailingMatch[1] : parsed.returnType).replace(/\s+/g, '');
              const returnWords = (trailingMatch ? trailingMatch[1] : parsed.returnType).trim().split(/\s+/);
              const isPrimitive = returnWords.every(word => primitiveReturnTypes.has(word));
              const hasPointerInTrailing = trailingMatch ? /[*&]/.test(trailingMatch[1]) : false;

              if (!isPrimitive && !hasPointerInTrailing) {
                const scopePrefix = currentScopePrefix();
                const fullName = parsed.name.startsWith('::') ? parsed.name : scopePrefix + parsed.name;
                if (fullName !== '::main') {
                  let needsInput = inMemberType() && !parsed.isStatic;
                  const args: string[] = [];
                  const paramRawInner = text.slice(stmtStart + openParen + 1, stmtStart + closeParen);
                  const rawParts = splitTopLevel(paramRawInner);
                  const maskedParts = splitTopLevel(paramsInnerMasked);
                  for (let idx = 0; idx < rawParts.length; idx++) {
                    const maskedPart = maskedParts[idx]?.trim() ?? '';
                    const rawPart = rawParts[idx]?.trim() ?? '';
                    if (!maskedPart || maskedPart === 'void') continue;
                    if (hasTopLevelEquals(maskedPart)) continue;
                    const sample = sampleForParameter(maskedPart);
                    if (!sample) needsInput = true;
                    args.push(sample ?? `/* ${rawPart.replace(/\s+/g, ' ').replaceAll('*/', '')} */`);
                  }
                  const leadTrim = text.slice(stmtStart, i).length - text.slice(stmtStart, i).trimStart().length;
                  functions.push({
                    name: fullName,
                    signature: paramsRaw.replace(/\s+/g, ' '),
                    start: stmtStart + leadTrim,
                    end: bodyEnd + 1,
                    offset: stmtStart + parsed.nameOffsetInHeader,
                    view: /(?:^|::)View$/.test(effectiveReturn),
                    call: `${fullName}(${args.join(', ')})`,
                    needsInput,
                  });
                }
              }
            }
          }
        }
      }

      stmtStart = bodyEnd + 1;
      i = bodyEnd + 1;
      continue;
    }
    i++;
  }

  return functions;
}

function findFunctionParamParen(header: string): number {
  // Scan backwards for the matching parameter list '(' right before trailing qualifiers/return type.
  // Skip attributes [[...]] and trailing noexcept(...) / requires(...)
  let idx = header.length - 1;
  while (idx >= 0 && /\s/.test(header[idx])) idx--;
  // Walk backwards past trailing return type `-> ...`
  const arrowIndex = header.lastIndexOf('->');
  const limit = arrowIndex !== -1 ? arrowIndex - 1 : idx;
  // Find the last ')' before limit that is not part of noexcept(...) or alignas(...)
  for (let pos = limit; pos >= 0; pos--) {
    if (header[pos] === ')') {
      let depth = 0;
      let open = -1;
      for (let j = pos; j >= 0; j--) {
        if (header[j] === ')') depth++;
        else if (header[j] === '(') {
          depth--;
          if (depth === 0) {
            open = j;
            break;
          }
        }
      }
      if (open === -1) return -1;
      const before = header.slice(0, open).trimEnd();
      if (/\b(?:noexcept|alignas|decltype|requires|__attribute__|static_assert)$/.test(before)) {
        pos = open;
        continue;
      }
      return open;
    }
  }
  return -1;
}

export function matchPreviewFunction(functions: PreviewFunction[], target: PreviewFunction): PreviewFunction | undefined {
  const named = functions.filter(item => item.name === target.name);
  const sameSig = named.filter(item => item.signature === target.signature);
  return sameSig.find(item => item.offset === target.offset)
    ?? (sameSig.length === 1 ? sameSig[0] : named.length === 1 ? named[0] : undefined);
}
