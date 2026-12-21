import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker?worker';
import { loader } from '@monaco-editor/react';

// Ensure Monaco loads purely from local bundle (zero CDN dependency for local use)
const globalScope = self as unknown as {
  MonacoEnvironment?: { getWorker: (_workerId: string, label: string) => Worker };
};

if (!globalScope.MonacoEnvironment) {
  globalScope.MonacoEnvironment = {
    getWorker() {
      return new editorWorker();
    },
  };
}

loader.config({ monaco });

// Global mutable LSP switch read by our registered completion providers
let lspCompletionEnabled = true;

export function setGlobalLspCompletionEnabled(enabled: boolean) {
  lspCompletionEnabled = enabled;
}

let providersRegistered = false;

interface RawSnippet {
  label: string;
  insertText: string;
  detail: string;
  documentation?: string;
  kind: 'snippet' | 'function' | 'keyword' | 'module' | 'class';
}

const PYTHON_COMPLETIONS: RawSnippet[] = [
  {
    label: 'fastio',
    insertText: 'import sys\ndata = sys.stdin.read().split()\n',
    detail: 'Python fast stdin reader',
    documentation: 'Reads all whitespace-delimited tokens from stdin.',
    kind: 'snippet',
  },
  {
    label: 'readline',
    insertText: 'sys.stdin.readline().strip()',
    detail: 'Read one line from stdin',
    kind: 'function',
  },
  {
    label: 'defaultdict',
    insertText: 'from collections import defaultdict\n${1:cnt} = defaultdict(${2:int})',
    detail: 'collections.defaultdict',
    kind: 'class',
  },
  {
    label: 'deque',
    insertText: 'from collections import deque\n${1:q} = deque([${2}])',
    detail: 'collections.deque (O(1) popleft / append)',
    kind: 'class',
  },
  {
    label: 'Counter',
    insertText: 'from collections import Counter\n${1:cnt} = Counter(${2:arr})',
    detail: 'collections.Counter',
    kind: 'class',
  },
  {
    label: 'heapq',
    insertText: 'import heapq\n',
    detail: 'Min-heap module (heappush, heappop, heapify)',
    kind: 'module',
  },
  {
    label: 'heappush',
    insertText: 'heapq.heappush(${1:heap}, ${2:item})',
    detail: 'Push item onto min-heap',
    kind: 'function',
  },
  {
    label: 'heappop',
    insertText: 'heapq.heappop(${1:heap})',
    detail: 'Pop smallest item from min-heap',
    kind: 'function',
  },
  {
    label: 'bisect_left',
    insertText: 'bisect.bisect_left(${1:arr}, ${2:x})',
    detail: 'Lower bound binary search index',
    kind: 'function',
  },
  {
    label: 'bisect_right',
    insertText: 'bisect.bisect_right(${1:arr}, ${2:x})',
    detail: 'Upper bound binary search index',
    kind: 'function',
  },
  {
    label: 'lru_cache',
    insertText: 'from functools import lru_cache\n\n@lru_cache(maxsize=None)\ndef ${1:dfs}(${2:i}):\n    ${3:pass}',
    detail: 'Top-down memoization decorator',
    kind: 'snippet',
  },
  {
    label: 'fenwick',
    insertText:
      'class Fenwick:\n    def __init__(self, n: int):\n        self.n = n\n        self.bit = [0] * (n + 1)\n\n    def add(self, i: int, delta: int = 1) -> None:\n        while i <= self.n:\n            self.bit[i] += delta\n            i += i & -i\n\n    def query(self, i: int) -> int:\n        s = 0\n        while i > 0:\n            s += self.bit[i]\n            i -= i & -i\n        return s\n',
    detail: 'Binary Indexed Tree / Fenwick Tree template',
    kind: 'snippet',
  },
  {
    label: 'enumerate',
    insertText: 'for ${1:i}, ${2:val} in enumerate(${3:arr}):\n    ${4:pass}',
    detail: 'Iterate with index and value',
    kind: 'snippet',
  },
  {
    label: 'inf',
    insertText: "float('inf')",
    detail: 'Positive infinity sentinel',
    kind: 'keyword',
  },
  {
    label: 'math.gcd',
    insertText: 'math.gcd(${1:a}, ${2:b})',
    detail: 'Greatest common divisor',
    kind: 'function',
  },
  {
    label: 'sorted_key',
    insertText: 'sorted(${1:arr}, key=lambda x: ${2:x[0]})',
    detail: 'Sort with custom key',
    kind: 'function',
  },
  {
    label: 'main',
    insertText: 'def solve() -> None:\n    ${1:pass}\n\nif __name__ == "__main__":\n    solve()\n',
    detail: 'Standard script entrypoint',
    kind: 'snippet',
  },
];

const CPP_COMPLETIONS: RawSnippet[] = [
  { label: 'expected', kind: 'snippet', detail: 'C++23 · <expected>', insertText: 'std::expected<${1:int}, ${2:std::string}>' },
  { label: 'filterview', kind: 'snippet', detail: 'std::views::filter · <ranges>', insertText: '${1:values} | std::views::filter([](auto x) { return ${2:x > 0}; })' },
  {
    label: 'bits',
    insertText:
      '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    ${1}\n    return 0;\n}\n',
    detail: 'C++23 competitive template with fast I/O',
    kind: 'snippet',
  },
  {
    label: 'fastio',
    insertText: 'ios::sync_with_stdio(false);\ncin.tie(nullptr);\n',
    detail: 'Untie cin/cout for fast stdin/stdout',
    kind: 'snippet',
  },
  {
    label: 'vector',
    insertText: 'vector<${1:int}> ${2:v}(${3:n});',
    detail: 'std::vector<T>',
    kind: 'class',
  },
  {
    label: 'vector2d',
    insertText: 'vector<vector<${1:int}>> ${2:dp}(${3:n}, vector<${1:int}>(${4:m}, ${5:0}));',
    detail: '2D std::vector matrix',
    kind: 'snippet',
  },
  {
    label: 'unordered_map',
    insertText: 'unordered_map<${1:int}, ${2:int}> ${3:mp};',
    detail: 'Hash map (average O(1) lookup)',
    kind: 'class',
  },
  {
    label: 'unordered_set',
    insertText: 'unordered_set<${1:int}> ${2:st};',
    detail: 'Hash set',
    kind: 'class',
  },
  {
    label: 'map',
    insertText: 'map<${1:int}, ${2:int}> ${3:mp};',
    detail: 'Ordered RB-tree map (O(log n))',
    kind: 'class',
  },
  {
    label: 'priority_queue',
    insertText: 'priority_queue<${1:int}> ${2:pq};',
    detail: 'Max-heap priority queue',
    kind: 'class',
  },
  {
    label: 'min_heap',
    insertText: 'priority_queue<${1:int}, vector<${1:int}>, greater<${1:int}>> ${2:pq};',
    detail: 'Min-heap priority queue',
    kind: 'snippet',
  },
  {
    label: 'deque',
    insertText: 'deque<${1:int}> ${2:dq};',
    detail: 'Double-ended queue (sliding window monotonic queue)',
    kind: 'class',
  },
  {
    label: 'sort',
    insertText: 'sort(${1:v}.begin(), ${1:v}.end());',
    detail: 'std::sort ascending',
    kind: 'function',
  },
  {
    label: 'sort_lambda',
    insertText:
      'sort(${1:v}.begin(), ${1:v}.end(), [](const auto& a, const auto& b) {\n    return ${2:a < b};\n});',
    detail: 'std::sort with custom comparator lambda',
    kind: 'snippet',
  },
  {
    label: 'lower_bound',
    insertText: 'lower_bound(${1:v}.begin(), ${1:v}.end(), ${2:x}) - ${1:v}.begin()',
    detail: 'First index with element >= x',
    kind: 'function',
  },
  {
    label: 'upper_bound',
    insertText: 'upper_bound(${1:v}.begin(), ${1:v}.end(), ${2:x}) - ${1:v}.begin()',
    detail: 'First index with element > x',
    kind: 'function',
  },
  {
    label: 'unique',
    insertText:
      'sort(${1:v}.begin(), ${1:v}.end());\n${1:v}.erase(unique(${1:v}.begin(), ${1:v}.end()), ${1:v}.end());',
    detail: 'Coordinate compression / deduplicate sorted vector',
    kind: 'snippet',
  },
  {
    label: 'fenwick',
    insertText:
      'struct Fenwick {\n    int n;\n    vector<long long> bit;\n    explicit Fenwick(int n) : n(n), bit(n + 1, 0) {}\n    void add(int i, long long delta = 1) {\n        for (; i <= n; i += i & -i) bit[i] += delta;\n    }\n    long long query(int i) const {\n        long long s = 0;\n        for (; i > 0; i -= i & -i) s += bit[i];\n        return s;\n    }\n};\n',
    detail: 'Fenwick / Binary Indexed Tree (1-indexed)',
    kind: 'snippet',
  },
  {
    label: 'emplace_back',
    insertText: 'emplace_back(${1})',
    detail: 'Construct element in-place at back',
    kind: 'function',
  },
  {
    label: 'accumulate',
    insertText: 'accumulate(${1:v}.begin(), ${1:v}.end(), 0LL)',
    detail: 'Sum elements as long long',
    kind: 'function',
  },
  {
    label: 'll',
    insertText: 'long long',
    detail: '64-bit signed integer',
    kind: 'keyword',
  },
];

function mapKind(k: RawSnippet['kind']): monaco.languages.CompletionItemKind {
  switch (k) {
    case 'snippet':
      return monaco.languages.CompletionItemKind.Snippet;
    case 'function':
      return monaco.languages.CompletionItemKind.Function;
    case 'class':
      return monaco.languages.CompletionItemKind.Class;
    case 'module':
      return monaco.languages.CompletionItemKind.Module;
    default:
      return monaco.languages.CompletionItemKind.Keyword;
  }
}

export function ensureMonacoProvidersRegistered() {
  if (providersRegistered) return;
  providersRegistered = true;

  const register = (lang: 'python' | 'cpp' | 'rust', items: RawSnippet[]) => {
    monaco.languages.registerCompletionItemProvider(lang, {
      triggerCharacters: ['.', ':', '_'],
      provideCompletionItems(model, position) {
        if (!lspCompletionEnabled) {
          return { suggestions: [] };
        }
        const word = model.getWordUntilPosition(position);
        const range: monaco.IRange = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        return {
          suggestions: items.map((item) => ({
            label: item.label,
            kind: mapKind(item.kind),
            detail: item.detail,
            documentation: item.documentation,
            insertText: item.insertText,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          })),
        };
      },
    });
  };

  register('rust', [
    { label: 'fastio', kind: 'snippet', detail: 'Rust 2024 (1.95) · stdin',
      insertText: 'use std::io::{self, Read};\nfn main() {\n    let mut input = String::new();\n    io::stdin().read_to_string(&mut input).unwrap();\n    let mut it = input.split_whitespace();\n    ${0}\n}' },
    { label: 'letelse', kind: 'snippet', detail: 'Rust · diverging else',
      insertText: 'let Some(${1:x}) = ${2:value} else { ${3:return}; };' },
  ]);
  register('python', PYTHON_COMPLETIONS);
  register('cpp', CPP_COMPLETIONS);
}

export { monaco };
