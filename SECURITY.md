# Security

Please report security problems privately: [open a report](https://github.com/neohaggard/splay/security/advisories/new) on GitHub, not an issue. Say what someone could do, and how to see it happen. Only the newest release gets fixes.

## What Splay protects

Splay runs on your computer, reads your source and writes to it. So these count as security problems:

- Another website, or another user of the computer, being able to read your source or change it.
- Splay writing outside the project you opened and its own folder, `~/.splay`.
- Splay reading or changing a `.env` file through the canvas.
- Your code, or anything about it, being sent anywhere.

The studio listens on `127.0.0.1` only, and its address carries a private key that is new each time. Anyone with that whole address on your computer can edit the open project, so leave the `#token=…` part out of bug reports.

Splay runs the app you open, as `npx expo start` does. Only open projects you trust. A project's own code doing harm when you open it isn't a problem in Splay.
