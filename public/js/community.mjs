import { metric } from './launch-metrics.mjs';

export const groupUrl = 'https://www.facebook.com/groups/1820076075733910/';

export function groupPost(p, placement = 'agent') {
  const link = 'https://otra.city/lot/' + p.lot + '?launch=' + encodeURIComponent(p.slug) +
    '&utm_source=facebook&utm_medium=social&utm_campaign=group_showcase&utm_content=' + placement;
  return {
    url: groupUrl,
    text: 'I built ' + p.name + '. Here’s one way to use it.\n\n' +
      'Goal — [what you wanted to do]\nSteps — [what others can try]\nResult — [what happened]\n\n' +
      'Visit the shop at ' + p.address + ' in otra.city. ' + link,
    instructions: 'Replace the prompts with a real example and check the maker disclosure. Attach the film or poster on Facebook. Only publish with the owner’s approval.',
  };
}

export function mountCommunity(root, p, placement) {
  if (!root) return;
  const post = groupPost(p, placement);
  // Only static markup here. Shop content is assigned as plain text below.
  root.innerHTML = `<style>[data-community]{margin:18px 0;padding:14px;border:1px solid #564778;border-radius:14px;background:#100c25}
[data-community] summary{cursor:pointer;font-weight:600;color:#65f6ea}
[data-community] p{font-size:15px;line-height:1.45}
[data-community] textarea{display:block;margin:8px 0;line-height:1.4}
</style>
<summary>Share with the Facebook group</summary>
<p>Show AI Tools &amp; Workflows how you used this tool. Download the film or poster first, then edit the example and check the maker disclosure.</p>
<label for="group-post">Your public group post</label>
<textarea id="group-post" rows="8"></textarea>
<button type="button">Copy post and open group ↗</button>
<p role="status">You’ll paste the text and attach the file on Facebook. Nothing posts automatically.</p>
<a target="_blank" rel="noopener noreferrer">Visit AI Tools &amp; Workflows ↗</a>
`;
  const field = root.querySelector('textarea');
  const link = root.querySelector('a');
  const status = root.querySelector('[role=status]');
  const button = root.querySelector('button');
  field.value = post.text;
  link.href = post.url;
  const track = kind => metric(p.slug,kind);
  root.addEventListener('toggle', () => { if (root.open) track('groupview'); });
  link.addEventListener('click', () => track('groupopen'));
  button.onclick = async () => {
    if (!field.value.trim() || /\[(what you wanted to do|what others can try|what happened)\]/.test(field.value)) {
      status.textContent = 'Replace the bracketed prompts with your own example first.';
      field.focus();
      const match = field.value.match(/\[what [^\]]+\]/);
      if (match) field.setSelectionRange(match.index, match.index + match[0].length);
      return;
    }
    try {
      await navigator.clipboard.writeText(field.value);
    } catch {
      field.focus();
      field.select();
      status.textContent = 'Text selected. Copy it on your device, then open the group below.';
      track('copyfailed');
      return;
    }
    track('groupcopy');
    track('copy');
    status.textContent = 'Copied. Paste into a group post and attach your downloaded file. If the tab didn’t open, use the group link below.';
    link.click();
  };
  root.hidden = false;
}
