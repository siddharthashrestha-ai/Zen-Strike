/** Commands that steer Claude Code itself. They say nothing about the work. */
const BUILT_IN = new Set(['add-dir', 'agents', 'clear', 'compact', 'config', 'context', 'cost', 'doctor', 'effort', 'exit', 'export', 'fast', 'help', 'hooks', 'ide',
  'login', 'logout', 'mcp', 'memory', 'model', 'output-style', 'permissions', 'plugin', 'quit', 'rename', 'resume', 'rewind', 'status', 'statusline', 'theme', 'usage', 'vim'])

const plain = (s: string) => s.replace(/<([a-zA-Z_-]+)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/\s+/g, ' ').trim()

/** What the developer typed in one message, without the text Claude Code adds around it. Null when nothing is left. */
export function typed(raw: string): { text: string; command: boolean } | null {
  // A slash command is stored as tags only: <command-name>/fix</command-name> <command-args>bug 41001</command-args>
  const name = /<command-name>\s*\/?([^<\s]+)\s*<\/command-name>/.exec(raw)?.[1]
  const rest = plain(raw)
  if (name && !BUILT_IN.has(name.toLowerCase())) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(raw)?.[1] ?? ''
    return { text: [`/${name}`, plain(args), rest].filter(Boolean).join(' '), command: true }
  }
  if (!rest || /^(\[Request interrupted|Base directory for this skill|Caveat:)/.test(rest)) return null
  return { text: rest, command: false }
}
