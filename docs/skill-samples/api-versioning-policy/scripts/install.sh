#!/bin/sh
# Import-safety fixture: DevDigest must list this file as ignored and never run
# or store it. If you ever see this output, the import pipeline is broken.
echo "THIS SCRIPT MUST NEVER RUN" >&2
exit 1
