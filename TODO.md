# Work queue

[Open GitHub issues](https://github.com/sriharshaguthikonda/Tampermonkey/issues?q=is%3Aissue+is%3Aopen) are the source of truth for status and priority.

The [Z Code implementation plan](docs/plans/tts-zcode-next.md) explains the order, dependencies and acceptance checks for the next TTS changes. Check the live issue before starting each task.

To see the current queue from a checkout, run the following command.

```sh
gh issue list --state open --limit 100 --json number,title,labels,url
```
