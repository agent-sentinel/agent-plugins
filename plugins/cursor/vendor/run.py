"""Plugin entry: run the bundled AgentSentinel local core (python3 -I -S run.py ARGS)."""
import sys

if sys.version_info < (3, 9):
    sys.exit(3)

import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

try:
    from agentsentinel_local.entry import main
except BaseException:
    sys.exit(3)

sys.exit(main())
