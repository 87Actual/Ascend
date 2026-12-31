// Translates Antigravity PreToolUse hook payloads into plain actions and returns a fail-closed decision.
// Antigravity workspace hooks fail open on non-zero exit or invalid JSON, so this adapter ALWAYS exits 0
// and emits {"decision":"deny",...} whenever anything goes wrong.
import { readFileSync } from 'node:fs';

// Tools that only track UI state or communicate with the user without touching files, shell, or network.
const HARMLESS = new Set([
  'update_focus',
  'update_steps',
  'ask_question',
  'manage_task',
  'manage_subagents',
  'send_message',
  'list_plugin_accounts',
  'search_marketplace',
]);

export function toAction(tool, args) {
  const a = args && typeof args === 'object' ? args : {};
  if (tool === 'read_file') {
    return { action: 'read', paths: [a.Path].filter(Boolean) };
  }
  if (tool === 'write_file') {
    return { action: 'write', paths: [a.Path].filter(Boolean), content: typeof a.Content === 'string' ? a.Content : '' };
  }
  if (tool === 'edit_file') {
    const edits = Array.isArray(a.Edits) ? a.Edits.map((e) => (e && typeof e.Replacement === 'string' ? e.Replacement : '')) : [];
    const content = [typeof a.Replacement === 'string' ? a.Replacement : '', ...edits].filter(Boolean).join('\n');
    return { action: 'write', paths: [a.Path].filter(Boolean), content };
  }
  if (tool === 'run_command') {
    return { action: 'command', command: typeof a.CommandLine === 'string' ? a.CommandLine : '' };
  }
  if (tool === 'search_web') {
    if (typeof a.domain === 'string' && a.domain.trim()) {
      const url = /^https?:\/\//i.test(a.domain) ? a.domain : `https://${a.domain}`;
      return { action: 'web', url };
    }
    return { action: 'other', content: JSON.stringify(a) };
  }
  if (HARMLESS.has(tool)) {
    return { action: 'other', content: JSON.stringify(a) };
  }
  // Subagents, workflows, MCP tools, or any unrecognized tool: ask before running.
  return { action: 'connector', connector: tool, content: JSON.stringify(a) };
}

function respond(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
  process.exit(0);
}

try {
  const raw = readFileSync(0, 'utf8');
  const input = JSON.parse(raw);
  const toolCall = input?.toolCall;
  if (!toolCall || typeof toolCall.name !== 'string' || typeof toolCall.args !== 'object' || toolCall.args === null) {
    throw new Error('the Antigravity hook message was not in the expected form');
  }
  const [{ checkAction }, { loadPolicy }] = await Promise.all([
    import('../check-action.mjs'),
    import('../lib.mjs'),
  ]);
  const r = checkAction({ ...toAction(toolCall.name, toolCall.args), cwd: input.cwd }, loadPolicy());
  if (r.decision === 'allow') {
    respond({ decision: 'allow' });
  }
  const reason = `Hook ${r.number}: ${r.reason}`;
  if (r.decision === 'block') {
    respond({
      decision: 'deny',
      reason: `${reason} Do not work around this. Tell the person what you needed and why.`,
    });
  }
  if (r.decision === 'ask') {
    respond({ decision: 'force_ask', reason });
  }
  if (r.decision === 'alert') {
    respond({ decision: 'allow', reason });
  }
  respond({ decision: 'deny', reason: 'The security hooks returned an unrecognized decision, so this was blocked.' });
} catch (e) {
  respond({
    decision: 'deny',
    reason: `The security hooks could not run, so this was blocked. ${e instanceof Error ? e.message : String(e)}`,
  });
}
