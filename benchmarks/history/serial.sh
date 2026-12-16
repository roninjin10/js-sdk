set -eo pipefail
declare -A skip=()
log="$RUNNER_TEMP/web-sdk-test.log"
passed=()
skipped=()
failed=()
for file in tests/*.test.ts tests/*.test.js tests/*.bun.ts tests/ui/*.test.ts; do
  reason="${skip[$file]:-}"
  if [[ -z "$reason" ]]; then
    echo "::group::$file"
    if ! bash "$GITHUB_WORKSPACE/.github/scripts/run-private-tests.sh" bun test "./$file" 2>&1 | tee "$log"; then
      failed+=("$file")
      echo "::error title=web-sdk test failed::$file"
    elif grep -Eq '\b0 pass\b' "$log" && grep -Eq '\b[1-9][0-9]* skip\b' "$log"; then
      # Every test was skipped at runtime; report the file's own reason.
      reason="$(grep -m1 -o 'Skipping .*' "$log" || echo "all tests skipped")"
    else
      passed+=("$file")
    fi
    echo "::endgroup::"
  fi
  if [[ -n "$reason" ]]; then
    skipped+=("$file")
    echo "SKIP $file: $reason"
    echo "::notice title=Skipped $file::$reason"
  fi
done
echo "Passed ${#passed[@]}, skipped ${#skipped[@]}, failed ${#failed[@]}"
printf 'PASS %s\n' "${passed[@]}"
printf 'SKIP %s\n' "${skipped[@]}"
if (( ${#failed[@]} > 0 )); then
  printf 'FAIL %s\n' "${failed[@]}"
  exit 1
fi
