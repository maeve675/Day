"""Only used by the native smoke check; move without clicking and restore afterwards."""
import ctypes
from ctypes import wintypes
import json
import sys

user32 = ctypes.windll.user32
user32.SetProcessDPIAware()
point = wintypes.POINT()
user32.GetCursorPos(ctypes.byref(point))
if len(sys.argv) == 3:
    user32.SetCursorPos(int(sys.argv[1]), int(sys.argv[2]))
print(json.dumps({'x': point.x, 'y': point.y}))
