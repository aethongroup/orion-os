p = ".github/workflows/build-iso.yml"
s = open(p).read()

old = """      - name: Say that this run was cancelled
        if: cancelled()
        run: |
          echo "CANCELLED: this run did not finish. A run is cancelled when a newer run"
          echo "arrives in the same concurrency group (stage: ${{ inputs.stages || 'all' }})."
          echo "If this was the release gate, the next full run is the gate. If it was a"
          echo "tail run, dispatch it again once the queue is clear - it measured nothing.\""""
new = """      - name: Say that this run was cancelled
        if: cancelled()
        run: |
          # Into the step summary and the heartbeat branch, not only into the log: run
          # 51628851517 was cancelled three hours in and its log answered BlobNotFound, so the
          # one sentence that explains a cancellation was written to a file that no longer
          # existed. Stage: ${{ inputs.stages || 'all' }}.
          bash tools/ci/say-cancelled.sh "before the build (stage: ${{ inputs.stages || 'all' }})\""""
assert old in s, "head cancelled step"
s = s.replace(old, new, 1)

# terminal step in the build job: the rows a cancelled run had already made
anchor = """      - name: Write proof/iso-last-run.json and push it"""
assert anchor in s, "last build step"
# find the end of that step: the next line starting a new step at the same indent, or the job boundary
idx = s.find(anchor)
end = s.find("\n\n  # ", idx)
if end < 0:
    end = s.find("\n  smoke:", idx)
assert end > idx
tail = """
      # A cancelled run keeps the rows it had made. The install test writes them to a file as
      # they are claimed and pushes them with the heartbeat; this is the last chance to say so
      # in a place that survives, because a cancelled job's log does not.
      - name: If this run was cancelled, keep the rows it had made
        if: cancelled()
        run: bash tools/ci/say-cancelled.sh "in the build job, after ${{ steps.install.outcome || 'unknown' }}"
"""
s = s[:end] + tail + s[end:]
open(p, "w").write(s)
print("workflow: cancellation survives the log")
