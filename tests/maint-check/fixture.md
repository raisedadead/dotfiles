# Maintenance checks

## Choose checks for your change

| Change | Paths           | Checks                                        |
| ------ | --------------- | --------------------------------------------- |
| Docs   | `docs/**`       | Local links and `test -f docs/MAINTENANCE.md` |
| Deploy | `deploy/**`     | S1 to S2                                      |
| Sub    | `dot_claude/**` | G2, then M1                                   |

## Shared

### S1: Drift

```sh
test -f ~/.dotfiles/docs/MAINTENANCE.md
```

Run `chezmoi-preview <target>` for each named path.

Expected: Exit 0.

### S2: Where

```sh
cd ~/.dotfiles && pwd
```

Expected: The root of the checkout.

### G2: Two blocks

```sh
echo hi
```

Expected: An empty status.

```sh
true
```

Expected: Exit 0.

### M1

```sh
touch written-by-m1
```

Expected: Exit 0. No WARN line.
