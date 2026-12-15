import { commandKey, commandKeys, templateOf } from "@t3tools/genui/state";
import { describe, expect, it } from "vite-plus/test";

describe("a proposed component's body", () => {
  it("is kept when it is HTML", () => {
    const html = '<div id="r"></div><script>r.textContent = props.title</script>';
    expect(templateOf(`\n${html}\n`)).toBe(html);
  });

  it("loses a Canvas tag or a fence around it", () => {
    expect(templateOf('<Canvas height="400" literal>\n<p>a</p>\n</Canvas>')).toBe("<p>a</p>");
    expect(templateOf("```html\n<p>a</p>\n```")).toBe("<p>a</p>");
  });

  it("becomes a script when only the script was written", () => {
    const js = "const { n } = window.props;\ndocument.write(`<b>${n}</b>`);";
    expect(templateOf(`<Canvas>\n${js}\n</Canvas>`)).toBe(`<script>\n${js}\n</script>`);
  });

  it("is left alone when text comes before the markup's own script", () => {
    const html = "Seats <script>draw()</script>";
    expect(templateOf(html)).toBe(html);
  });
});

describe("which command a source names", () => {
  it("ignores endings that only choose the output to show", () => {
    for (const ran of [
      "python3 a.py 2>&1",
      "python3 a.py 2>&1 | head -50",
      "python3 a.py | tail -n 3",
    ])
      expect(commandKey(ran)).toBe("python3 a.py");
  });

  it("keeps everything that runs something else", () => {
    for (const other of ["python3 a.py; rm -rf b", "python3 a.py | sh", "python3 a.py > out.txt"])
      expect(commandKey(other)).toBe(other);
  });

  it("counts the parts of a plain chain, and nothing doubtful", () => {
    for (const [ran, want] of [
      ["ls -la && python3 a.py", ["ls -la && python3 a.py", "ls -la", "python3 a.py"]],
      [
        "cat 'x && y.csv' && echo --- && python3 a.py 2>&1 | head -5",
        [
          "cat 'x && y.csv' && echo --- && python3 a.py",
          "cat 'x && y.csv'",
          "echo ---",
          "python3 a.py",
        ],
      ],
      ["echo 'a'; python3 a.py", ["echo 'a'; python3 a.py", "echo 'a'", "python3 a.py"]],
      // What follows a part that moves the shell would run somewhere else.
      ["ls && cd sub && python3 a.py", ["ls && cd sub && python3 a.py", "ls"]],
      ["X=1 && python3 a.py", ["X=1 && python3 a.py"]],
      // A part that may never have run, or is not a command at all.
      ["true || rm a", ["true || rm a"]],
      ["false && rm a; true", ["false && rm a; true"]],
      ["if x; then rm a; fi", ["if x; then rm a; fi"]],
      ['echo "a && rm b"', ['echo "a && rm b"']],
      ["echo it's && rm b", ["echo it's && rm b"]],
      ["echo $(x && rm b)", ["echo $(x && rm b)"]],
      ["cat <<E\na && rm b\nE", ["cat <<E\na && rm b\nE"]],
      ["ls # && rm b", ["ls # && rm b"]],
    ] as const)
      expect(commandKeys(ran)).toEqual(want);
    for (const cd of ["cd /p", "cd /p/", 'cd "/p"'])
      expect(commandKeys(`${cd} && python3 a.py`, "/p")).toContain("python3 a.py");
    for (const cd of ["cd /q", "cd /p/sub", "cd ..", "cd"])
      expect(commandKeys(`${cd} && python3 a.py`, "/p")).not.toContain("python3 a.py");
  });
});
