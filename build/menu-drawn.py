#!/usr/bin/env python3
"""Exit 0 if the screenshot shows something lit (the boot menu is drawn)."""
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("L")
lit = sum(1 for v in im.getdata() if v > 60)
sys.exit(0 if lit > 3000 else 1)
