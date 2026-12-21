import os

app = os.path.abspath("out/RealIDE.app")
files = [app]
symlinks = {"Applications": "/Applications"}
icon = os.path.join(app, "Contents/Resources/RealIDE.icns")
background = defines["background"]
format = "ULMO"
window_rect = ((180, 180), (600, 340))
icon_size = 108
text_size = 14
icon_locations = {"RealIDE.app": (151, 178), "Applications": (449, 178)}
