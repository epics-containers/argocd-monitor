"""Configuration file for the Sphinx documentation builder."""

import json
import sys
from pathlib import Path
from subprocess import CalledProcessError, check_output

import requests
import yaml

# -- General configuration ------------------------------------------------

project = "argocd-monitor"

# Get version from git
root = Path(__file__).absolute().parent.parent
try:
    git_describe = check_output(
        "git describe --tags --always".split(), cwd=root
    ).decode().strip()
except CalledProcessError:
    git_describe = "dev"

release = git_describe
if "+" in release or "-" in release:
    try:
        version = check_output(
            "git branch --show-current".split(), cwd=root
        ).decode().strip() or "dev"
    except CalledProcessError:
        version = "dev"
else:
    version = release

extensions = [
    "sphinx.ext.intersphinx",
    "sphinx_copybutton",
    "sphinx_design",
    "myst_parser",
    "sphinxcontrib.mermaid",
]

myst_enable_extensions = ["colon_fence"]

nitpicky = True

master_doc = "index"

exclude_patterns = ["_build", "_generated"]

pygments_style = "sphinx"

linkcheck_ignore = [r"http://localhost:\d+/"]

copybutton_prompt_text = r">>> |\.\.\. |\$ |In \[\d*\]: | {2,5}\.\.\.: | {5,8}: "
copybutton_prompt_is_regexp = True

# -- Options for HTML output -------------------------------------------------

html_theme = "pydata_sphinx_theme"
github_repo = "argocd-monitor"
github_user = "epics-containers"
switcher_json = f"https://{github_user}.github.io/{github_repo}/switcher.json"
try:
    switcher_exists = requests.get(switcher_json, timeout=5).ok
except requests.RequestException:
    switcher_exists = False
if not switcher_exists:
    print(
        "*** Can't read version switcher, is GitHub pages enabled? \n"
        "    Once Docs CI job has successfully run once, set the "
        "Github pages source branch to be 'gh-pages' at:\n"
        f"    https://github.com/{github_user}/{github_repo}/settings/pages",
        file=sys.stderr,
    )

html_theme_options = {
    "logo": {
        "text": project,
        "image_light": "_static/logo-light.svg",
        "image_dark": "_static/logo-dark.svg",
    },
    "use_edit_page_button": True,
    "github_url": f"https://github.com/{github_user}/{github_repo}",
    "switcher": {
        "json_url": switcher_json,
        "version_match": version,
    },
    "check_switcher": False,
    "navbar_end": ["theme-switcher", "icon-links", "version-switcher"],
    "navigation_with_keys": False,
}

html_context = {
    "github_user": github_user,
    "github_repo": github_repo,
    # Edit links always point at main: tag and branch builds may not exist there.
    "github_version": "main",
    "doc_path": "docs",
}

html_show_sphinx = False
html_show_copyright = False

# Wider article column on pages without the secondary sidebar (see custom.css).
html_static_path = ["_static"]
html_css_files = ["custom.css"]
html_favicon = "_static/favicon.svg"


# -- Generated Helm values reference -------------------------------------------

CHART = root / "helm" / "argocd-monitor"
GENERATED = Path(__file__).parent / "_generated" / "helm-values.md"


def _cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", " ")


def _rows(values: dict, schema: dict, prefix: str = ""):
    """Yield (key, default, description) for each leaf of values.yaml."""
    props = schema.get("properties", {})
    for key, value in values.items():
        path = f"{prefix}{key}"
        node = props.get(key, {})
        if isinstance(value, dict) and value:
            yield from _rows(value, node, f"{path}.")
            continue
        desc = node.get("description", "")
        if "enum" in node:
            desc = desc.rstrip(".") + ". One of: " + ", ".join(f"`{e}`" for e in node["enum"]) + "."
        yield path, json.dumps(value), desc


def write_helm_values(app) -> None:
    """Render values.yaml defaults and values.schema.json descriptions as a table."""
    values = yaml.safe_load((CHART / "values.yaml").read_text())
    schema = json.loads((CHART / "values.schema.json").read_text())
    lines = ["| Value | Default | Description |", "|---|---|---|"]
    for path, default, desc in _rows(values, schema):
        lines.append(f"| `{path}` | `{_cell(default)}` | {_cell(desc)} |")
    text = "\n".join(lines) + "\n"
    GENERATED.parent.mkdir(exist_ok=True)
    # Only rewrite on change, so sphinx-autobuild does not loop.
    if not GENERATED.exists() or GENERATED.read_text() != text:
        GENERATED.write_text(text)


def setup(app):
    app.connect("builder-inited", write_helm_values)
