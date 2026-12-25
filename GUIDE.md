# Wellput

Wellput helps you turn rough thoughts into clear posts, quotes and replies on X. It runs in Chrome and uses your local Codex CLI on Windows, macOS or Linux. You review and publish each draft yourself.

<img src="preview.png" width="360" alt="Wellput’s message field and length menu in light mode"> <img src="preview-dark.png" width="360" alt="Wellput after updating X, with Undo and Drafts available in dark mode">

## Open Wellput

### Install from a GitHub release

Use desktop Google Chrome, Node.js 20+ with npm, and Codex CLI signed in with ChatGPT. Check the session with `codex login status`. To install v1.9.1, run this in PowerShell or Terminal.

```sh
npx --yes https://github.com/clankerabuse/wellput/releases/download/v1.9.1/wellput-setup-1.9.1.tgz
```

If PowerShell blocks the npm script, use `npx.cmd` instead of `npx`. For a downloaded release, run `npx --yes ./wellput-setup-1.9.1.tgz` in the download directory.

1. Setup installs the helper and opens the Wellput folder. Keep its Extension folder in place.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the Extension folder. For an update, run the newer release command and click **Reload**.
3. Choose **Open X** on the welcome screen. If Codex needs a login, run `codex login` and choose ChatGPT.

This targets regular desktop Google Chrome. Browser variants, sandboxed Linux packages and custom Chrome data directories may require different host paths.

Click X’s composer, then the blue plane or **Alt+X**. Wellput shows **New post**, **Quoting @handle** or **Replying to @handle**. A focused reply dialog with an identifiable parent takes priority over the page URL.

**X is your working draft.** Wellput follows the current text and character count as you type. Drafts and corrections go straight into the connected composer. Wellput stays open until you click **Post** or **Reply** in X. It never publishes for you.

You can also open Wellput from a post with **Alt+X** or the pinned toolbar icon. Without a connected composer, drafts appear in Wellput for review. Click the reply box to connect it, then **Insert in X** to use a preview.

Switch tabs or visit another page and Wellput stays with the original page. Return in the same tab to pick up where you left off. Drag the header to move the panel. If you minimize it with the minus button, **Esc** or **Alt+X**, it stays minimized until you reopen it. A spinning ring on the plane means a request is in progress. A dot means there’s an update.

## Write a reply

1. Write in X and choose **Rewrite**, or type an idea or instruction in Wellput and press **Enter**. You can edit directly in X between requests. **Using your X edits** means the next request will use your changes.
2. **Proofread** checks the current X text and keeps any unsent instruction in Wellput. If X is empty, it checks text you type in Wellput. Questions and **Ideas** let you discuss your wording without changing X.
3. Click the character count to set **Short** (140), **Medium** (280) or **Max** (25,000). Use **Shorten** if you go over the limit.
4. **Undo** restores the text from before the last Wellput edit. It disappears if you change the text yourself. **Drafts** opens saved versions to compare, copy, edit or insert. Use the clock icon for the conversation.
5. If you change or clear X while Wellput is working, it leaves your edits intact and shows the result for review. Drafts over your limit and results returned while the panel is minimized also stay in preview. Inserting a preview asks before replacing newer edits.

Click the model menu beside Wellput to choose a model. Default lets Codex choose the model and reasoning level. Selecting a specific model reveals its supported reasoning levels on a slider. Wellput remembers this preference locally across posts and browser restarts.

| Shortcut | Action |
| --- | --- |
| Alt+X | Open Wellput on a post or from a composer, or minimize the panel |
| Enter | Send your message or use the displayed draft action |
| Shift+Enter | Insert a line break in a message |
| Ctrl+Enter | Save a manual draft edit |
| Escape | Close Ideas, a menu, confirmation or conversation, or minimize from the main view |

## Privacy and limits

While connected, Wellput reads your composer locally to update the count and controls. Typing alone sends nothing to OpenAI. Proofreading sends only the text being checked. Drafting and discussion use your current text, instruction, visible source post and author when replying or quoting, and up to 16 recent exchanges, including earlier composer notes. Use **Start fresh** before switching accounts to keep the current conversation private. Wellput does not read media or the full thread. If Wellput cannot identify the target, open the specific post directly and expand its text.

Chrome session storage remembers open panels and their positions by page and tab. It keeps up to 12 revisions, 40 exchanges, your unsent message, an in-progress manual edit and the previous text for Undo per post per tab. Use **Start fresh** to clear the current post’s history. Closing the tab clears its saved drafts and panel positions. Keep the page loaded during generation. Wellput uses ephemeral, read-only Codex sessions with the shell tool disabled. An overlong draft may be shortened in up to two additional requests. Model discovery and account actions do not send post text.

Counts use twitter-text. X's composer is the final check for length and timeline display. See [X post types](https://help.x.com/en/using-x/types-of-posts).

## Connection and data

The command runs the bundled Node helper, copies it in the Bridge subfolder of %LOCALAPPDATA%\Wellput (Windows), ~/Library/Application Support/Wellput (macOS), or ~/.local/share/Wellput (Linux by default) and registers local.wellput.writer for this extension and OS user. It records the CLI and profile paths. Codex handles credentials. No tokens are copied into Chrome. All Chrome profiles using this helper share the selected Codex account. Usage counts toward that account. The CLI must be signed in using ChatGPT.

**Disconnect Wellput** pauses writing through this helper without logging out of Codex. Reconnect from Wellput. Clear conversations before switching accounts. To remove the helper, remove the extension, on macOS or Linux remove local.wellput.writer.json from Chrome’s NativeMessagingHosts directory, or on Windows delete the current user's Software\Google\Chrome\NativeMessagingHosts\local.wellput.writer registry entry if it points at this bridge, then remove the Bridge folder. Previous standalone companion or isolated Codex profiles are left untouched.

## Development

Run `npm ci` and `npm run build` on Windows to create the distribution files. Attach `dist/wellput-setup-1.9.1.tgz` to the matching GitHub release. The archive includes the unpacked extension and helper without any machine-specific setup paths.

Run `npm run build:extension` after changing the helper. Run setup again to refresh the registered copy. From this checkout, `node extension/bridge.cjs --setup dfialnhcenlifjccooncpcobekjkfijb` targets the unpacked extension. For a portable build, open a terminal in the unpacked extension folder containing `bridge.cjs` before pasting the setup command. The GitHub installer writes local paths at installation time. The store ZIP uses the runtime extension ID and finds the checksum-matched bundle under Chrome's default Windows user data directory. Custom user data directories need a manual path. The older installer files are for the previous standalone integration only.

Run `npm ci` and `npm run build` to regenerate the bundled twitter-text counters. Install Chromium with `npx playwright install chromium`.

- `npm run test:ui` exercises the extension with simulated X markup and fixed responses. It checks navigation and tab isolation, Post and Reply buttons, direct edits in X, Undo, changes during generation, keyboard controls, minimized generation, manual revisions, theme changes, compact layouts, delayed and incomplete pastes, and rich-text composer formatting and setup without sending drafts to OpenAI. Set `$env:WELLPUT_SCREENSHOTS='1'` in PowerShell to save high-resolution screenshots to your temporary directory.
- `npm test` includes those checks plus the integration tests with real ChatGPT calls that consume usage. Run after signing in. The tests cover post targeting, navigation, reply dialogs, discussion, drafting, length limits, copying, inserting drafts and preserving newer edits. They use simulated X pages and do not verify live X markup or account access.
