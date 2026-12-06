# Writes tests/sim/fixtures/long-file.py (about 1,500 lines of student-style Python, no classes,
# decorators, type hints, comprehensions, lambdas or string methods).  Run: python tests/sim/genLongFile.py
import os

here = os.path.dirname(os.path.abspath(__file__))
out = []


def add(*rows):
    for r in rows:
        out.append(r)


add(
    "# Long file for the design studio: a term's worth of small lab programs in one place.",
    "# Every section has a function, a loop and a short report, like a real lab sheet.",
    "",
    "course_name = \"Introduction to Computing\"",
    "pass_mark = 50",
    "report = []",
    "",
)

topics = ["marks", "temperature", "shopping", "distance", "scores", "water", "steps", "savings", "grades", "queue"]

for i in range(1, 63):
    t = topics[i % len(topics)]
    name = "%s_%d" % (t, i)
    add(
        "# ---------------------------------------------------------------- lab %d: %s" % (i, t),
        "def total_%s(values):" % name,
        "    total = 0",
        "    for v in values:",
        "        total = total + v",
        "    return total",
        "",
        "def average_%s(values):" % name,
        "    if len(values) == 0:",
        "        return 0",
        "    return total_%s(values) / len(values)" % name,
        "",
        "def label_%s(value):" % name,
        "    if value >= 70:",
        "        return \"high\"",
        "    elif value >= pass_mark:",
        "        return \"middle\"",
        "    else:",
        "        return \"low\"",
        "",
        "data_%s = [%d, %d, %d, %d, %d]" % (name, 40 + i % 30, 55 + i % 20, 62 + i % 25, 71 + i % 15, 48 + i % 40),
        "avg_%s = average_%s(data_%s)" % (name, name, name),
        "report.append(\"%s: \" + str(round(avg_%s, 1)) + \" \" + label_%s(avg_%s))" % (name, name, name, name),
        "",
    )

add(
    "# ---------------------------------------------------------------- summary",
    "print(course_name)",
    "count = 0",
    "while count < len(report):",
    "    print(report[count])",
    "    count = count + 1",
    "print(\"labs done:\", len(report))",
)
text = "\n".join(out) + "\n"
with open(os.path.join(here, "fixtures", "long-file.py"), "w", encoding="utf-8", newline="\n") as f:
    f.write(text)
print("wrote long-file.py", len(out), "lines")
