# Wellput

Wellput helps you turn rough thoughts into clear posts, quotes and replies on X. It runs in Chrome and uses a separate Codex CLI profile on Windows. You review and publish each draft yourself.

<img src="preview.png" width="360" alt="Wellput’s message field and length controls in light mode"> <img src="preview-dark.png" width="360" alt="A draft with revision controls, feedback and follow-up prompts in dark mode">

## Open Wellput

For a first install, run `./setup.ps1` in PowerShell from this folder. To pick up an update, **reload Wellput** in `chrome://extensions` and refresh the X tab. For a new installation, enable **Developer mode**, choose **Load unpacked**, and select the **extension** folder beside this file. See [Maintenance](#maintenance) for registering the helper.

To write an original post or quote a post, click in the X composer and open the blue paper plane or press **Alt+X**. Check for **New post** or **Quoting @handle**, then choose **Draft post** or type an idea in Wellput.

On an X post, press **Alt+X** or click the pinned toolbar icon to draft from the post URL. To include notes from X or apply a draft, focus the reply box and open Wellput with the blue paper plane or **Alt+X**. A focused reply dialog with an identifiable parent post takes priority over the URL. Check **Replying to @handle** before sending.

Wellput stays open while you type in X’s composer. If you opened it from the post first, click the reply box to connect it. Drag the header to move Wellput. Click the minus button to minimize it, even while it’s working. A spinning ring on the paper plane indicates work in progress. A dot means there’s an update. Keep the tab open until the request finishes.

## Write a reply

For a quick proofread, click the green check mark labeled **grammar/spelling** on hover. It checks the text in Wellput’s message field. If the field is empty, it checks the selected draft or, if there’s no draft, the connected X composer. It corrects grammar, spelling, punctuation and capitalization while preserving your point, tone and intentional slang. Review the result before you **Apply** it. If it’s over the limit, you decide whether to shorten it.

1. Type your thoughts in X’s composer and choose **Draft reply**, or write directly in Wellput and press **Enter**. A question starts a discussion. A request for wording produces a draft.
2. Choose **Short** (140), **Medium** (280) or **Max** (25,000) to set the character limit. The meter updates immediately. If a shorter limit puts your draft over, choose **Shorten**, edit it, or raise the limit.
3. To explore the idea, click either suggestion below the message field. Wellput sends the suggestion along with your message and leaves your draft intact. Suggestions adapt to your wording and previous exchanges. Choose **Draft this** to turn the discussion into a reply.
4. Choose **Edit** to revise the draft yourself. **Save edit** creates a new revision. Use the arrows to compare versions, or select the clock icon to open **Conversation** and jump to drafts from previous exchanges.
5. **Apply** puts the selected draft into X’s composer for review. Wellput asks before replacing newer edits. **Copy** works even when you’re over the selected limit. Use the compose icon in the header to **Start fresh** for this post.

Click **Default** beside Wellput to choose a model. Default lets Codex choose the model and reasoning level. Selecting a specific model reveals its supported reasoning levels on a slider. Wellput remembers this preference locally across posts and browser restarts.

| Shortcut | Action |
| --- | --- |
| Alt+X | Open Wellput on a post or from a composer, or minimize the panel |
| Enter | Send your message or use the displayed draft action |
| Shift+Enter | Insert a line break in a message |
| Ctrl+Enter | Save a manual draft edit |
| Escape | Close a menu, confirmation or conversation, then minimize from the main view |

## Privacy and limits

The grammar check sends only the text being checked to Codex. For drafting and discussion, Wellput shares your composer text, the visible source text and author when replying or quoting, the selected draft and the last 16 exchanges, including earlier composer notes. This uses your Codex account and usage allowance. Wellput does not read media or the full thread. If Wellput cannot identify the target, open the specific post directly and expand its text.

Chrome session storage keeps up to 12 revisions, 40 exchanges, your unsent message and an in-progress manual edit per post per tab. Returning to a post in that tab restores your drafts. Use **Start fresh** to clear the current post’s history. Closing the tab clears its saved drafts. Keep the tab open during generation. The local helper runs ephemeral read-only Codex sessions. No API key is stored by Wellput.

Counts use twitter-text. X's composer is the final check for length and timeline display. See [X post types](https://help.x.com/en/using-x/types-of-posts).

## Maintenance

Click **Sign in with ChatGPT** in Wellput and finish in the browser window opened by Codex. Return to Wellput when done. Open the model menu and choose **Sign out of Wellput** to disconnect. Wellput stores its own Codex profile under `%LOCALAPPDATA%\Wellput\codex`. Desktop Codex keeps its own session. For the Windows Store version, Wellput looks up the current installation each time, so normal app updates need no setup. If you sign out or your authorization expires, sign in through Wellput again and retry the request.

After moving this directory, Node.js, or a standalone Codex executable, run the following from this folder in PowerShell and reload the extension.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\setup.ps1
```

Setup uses Node.js and codex.exe on PATH. It writes host/launch.cmd, host/native.json and the current user's Chrome native messaging registration for local.wellput.writer. To uninstall, remove Wellput from Chrome and run the following.

```powershell
Remove-Item -LiteralPath 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\local.wellput.writer'
```

## Development

Run `npm ci` and `npm run build` to regenerate the bundled twitter-text counters. Install Chromium with `npx playwright install chromium`.

- `npm run test:ui` exercises the extension with simulated X markup and fixed responses. It checks keyboard controls, minimized generation, manual revisions, theme changes, errors and compact layouts without using Codex. Set `$env:WELLPUT_SCREENSHOTS='1'` in PowerShell to save high-resolution screenshots to your temporary directory.
- `npm test` includes those checks plus the integration tests with real Codex calls. Run after setup. The tests cover post targeting, navigation, reply dialogs, discussion, drafting, length limits, copy, apply and preserving newer edits. They use simulated X pages and do not verify live X markup or account access.
