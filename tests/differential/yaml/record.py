import json, sys, yaml
cases = json.load(open(sys.argv[1]))
out = {}
for k, v in cases.items():
    try:
        out[k] = {"ok": True, "value": yaml.safe_load(v)}
    except Exception as e:
        out[k] = {"ok": False}
json.dump(out, open(sys.argv[2], "w"), indent=1, sort_keys=False, default=str)
