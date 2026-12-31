// Translates Claude Code's hook messages into plain actions, and the answer back again.
// If anything goes wrong it blocks, because a guard that fails open is not a guard.
// Message format: https://code.claude.com/docs/en/hooks
import { readFileSync } from 'node:fs';

// Tools that only plan, track or ask. They touch no files, commands or websites.
const HARMLESS = new Set(['AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode', 'TodoWrite', 'TaskCreate', 'TaskGet', 'TaskList', 'TaskUpdate', 'TaskStop', 'ToolSearch', 'Agent', 'Skill', 'WebSearch', 'SubagentHandback']);

export function toAction(tool, i) {
  if (tool === 'Read') return { action: 'read', paths: [i.file_path] };
  if (tool === 'Write') return { action: 'write', paths: [i.file_path], content: i.content };
  if (tool === 'Edit') return { action: 'write', paths: [i.file_path], content: i.new_string };
  if (tool === 'NotebookEdit') return { action: 'write', paths: [i.notebook_path], content: i.new_source };
  if (tool === 'Glob' || tool === 'Grep') return { action: 'read', paths: [i.path, i.glob, tool === 'Glob' ? i.pattern : null].filter(Boolean) };
  if (tool === 'Bash' || tool === 'PowerShell' || (tool === 'Monitor' && i.command)) return { action: 'command', command: i.command };
  if (tool === 'WebFetch') return { action: 'web', url: i.url };
  if (tool.startsWith('mcp__')) return { action: 'connector', connector: tool.split('__')[1], content: JSON.stringify(i) };
  if (HARMLESS.has(tool)) return { action: 'other', content: JSON.stringify(i) };
  return { action: 'connector', connector: tool, content: JSON.stringify(i) }; // unknown tool: ask
}

try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  if (!input.tool_name || typeof input.tool_input !== 'object') throw new Error('the message was not in the expected form');
  const [{ checkAction }, { loadPolicy }] = await Promise.all([import('../check-action.mjs'), import('../lib.mjs')]);
  const r = checkAction({ ...toAction(input.tool_name, input.tool_input), cwd: input.cwd }, loadPolicy());
  const reason = `Hook ${r.number}: ${r.reason}`;
  if (r.decision === 'block') { console.error(`${reason} Do not work around this. Tell the person what you needed and why.`); process.exit(2); }
  if (r.decision === 'ask') console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason } }));
  if (r.decision === 'alert') console.log(JSON.stringify({ systemMessage: reason }));
  process.exit(0);
} catch (e) {
  console.error(`The security hooks could not run, so this was blocked. ${e.message}`);
  process.exit(2);
}
