"""Fails when an installed library behind a requirements file is not pinned in it.

    python check-pins.py requirements.txt     (after pip install -r requirements.txt)
"""
import sys
from importlib import metadata

from packaging.requirements import Requirement
from packaging.utils import canonicalize_name


def problems(lines):
    wanted = [Requirement(l) for l in (x.strip() for x in lines) if l and not l.startswith("#")]
    wanted = [r for r in wanted if r.marker is None or r.marker.evaluate()]
    pins = {canonicalize_name(r.name): r for r in wanted}
    found = [f"{r.name} is not pinned with ==" for r in wanted
             if [s.operator for s in r.specifier] != ["=="]]
    queue = [(r.name, frozenset(r.extras)) for r in wanted]
    seen = set()
    while queue:
        name, extras = queue.pop()
        key = (canonicalize_name(name), extras)
        if key in seen:
            continue
        seen.add(key)
        try:
            dist = metadata.distribution(name)
        except metadata.PackageNotFoundError:
            found.append(f"{name} is not installed")
            continue
        pin = pins.get(key[0])
        if pin is None:
            found.append(f"add {name}=={dist.version}")
        elif not pin.specifier.contains(dist.version, prereleases=True):
            found.append(f"{name} {dist.version} is installed, the file says {pin.specifier}")
        for text in dist.requires or []:
            need = Requirement(text)
            if need.marker is None or any(need.marker.evaluate({"extra": e}) for e in extras or {""}):
                queue.append((need.name, frozenset(need.extras)))
    return sorted(set(found))


if __name__ == "__main__":
    with open(sys.argv[1], encoding="utf-8") as handle:
        result = problems(handle)
    print("\n".join(result) if result else "Every installed library is pinned")
    sys.exit(1 if result else 0)
