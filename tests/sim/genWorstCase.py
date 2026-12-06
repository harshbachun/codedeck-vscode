# Writes tests/sim/fixtures/worst-case.py. Run: python tests/sim/genWorstCase.py
import os

here = os.path.dirname(os.path.abspath(__file__))
long_call = 'print("' + "x" * 151 + '")'
assert len(long_call) == 160
lines = [
    "# Worst-case file for the design studio: every awkward shape a student file can have.",
    "# " + "This comment is very long on purpose, it keeps going well past any sensible screen width so the code viewer must scroll sideways. " * 3,
    "",
    long_call,
    "",
    "t\u00fcr_say\u0131s\u0131 = 3",
    "\u540d\u524d = \"\u30c6\u30b9\u30c8\"",
    "greeting = \"Hello \U0001F44B world \U0001F30D, tabs:\there\tand\tthere\"",
    "print(greeting, \u540d\u524d, t\u00fcr_say\u0131s\u0131)",
    "",
    "total = 0",
]
depth = 0
for i in range(8):
    pad = "    " * depth
    if i % 3 == 0:
        lines.append(pad + "for n%d in range(2):" % i)
    elif i % 3 == 1:
        lines.append(pad + "if total >= 0:")
    else:
        lines.append(pad + "while total < %d:" % (i + 1))
    depth += 1
inner = "    " * depth
lines.append(inner + "total = total + 1")
lines.append(inner + "print(\"depth 8 reached, total is\", total)")
lines.append("")
lines.append("# a second very long line made of one expression")
lines.append("answer = " + " + ".join(str(i) for i in range(1, 41)))
lines.append("print(answer)")
text = "\n".join(lines) + "\n"
with open(os.path.join(here, "fixtures", "worst-case.py"), "w", encoding="utf-8", newline="\n") as f:
    f.write(text)
print("wrote worst-case.py", len(lines), "lines")
