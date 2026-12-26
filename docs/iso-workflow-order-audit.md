# ORBIT ISO workflow order audit

Audited December 26, 2026. The order below was checked on `orion-os` main `d4bc7ba`; a follow-up commit, `38bc06d`, moved seven static checks ahead of ISO creation and recorded whether the static language gate ran or was skipped because the run borrowed an ISO. This was a source and Actions job audit, not a new ISO build or release.

| Order in `build` | What the step proves |
| --- | --- |
| Checkout, source/commit checks, disk cleanup, install build tools | Runner and checkout readiness. These can fail before any pack verdict. |
| Fetch the picker generator, then `lang_gate` | The language fixtures run first. For a new ISO, `--prepare` scans the selected shell, checks its drawn-key packs, and records the input hash lock. The run captures the step, its exit code and the refusal line. |
| Picker-index check and other pre-build checks | The pack census must agree with the picker before ISO creation. The index step currently fetches the same generator a second time. |
| Build ISO, inspect, prove boot/install/update | A new ISO consumes the locked shell inputs. The `iso_run` branch downloads an earlier artifact instead. Boot and install are not evidence if their guarded steps were skipped. |
| Browser language check | The step runs last, but `always()` allows it to run after a static-gate failure and without a built ISO. The command checks the checkout shell by default, not the mounted ISO, and explicitly evaluates `ar` and `fr`; it is not evidence for all 98 languages. |
| Publish job | Depends on successful build and split jobs, with install evidence required before release. The independent verdict job can report an earlier failure without publishing an ISO. |

[Actions run 51945502907, build job](https://github.com/aethongroup/orion-os/actions/runs/51945502907/job/160605440605) confirms the order: step 13 installed tools successfully; step 20 refused the static keys; step 21 skipped the picker-index check; step 43 skipped ISO creation; step 76 ran and failed the browser language check anyway. No ISO was built in that job. [Re-vendor run 51987006805](https://github.com/aethongroup/orion-os/actions/runs/51987006805/job/160736272321) predates the reached/not-reached commit and shows skipped fetch, index, pack gate and commit. It does not show that the pack gate passed.

Remaining follow-up in `build-iso.yml`: either condition the two-locale browser check on a successful ISO when it is meant as ISO evidence, or label it as independent two-locale checkout diagnostics. Move the static language preflight ahead of expensive runner setup after checking its own small dependencies. Fetch the pinned language index generator once and reuse it for both static checks. For `iso_run` proofs, continue to say explicitly which checks are about the checkout and which are about the reused artifact. None of these recommendations weakens an existing release check.
