# Phase 6.1a — rejected user endpoint review
Base: 2b5b06eb26b6fc70238154d582cccc9ed92a7e3b (v56-dev15.7.2); development build v56-dev15.8.1.
The reported main v56-dev15.6.26, 126cc+, SMART, Kanmon 2/6 case rejected a 401m goal offset. The original coordinates and response are unavailable.
- Keep 300m client limit, stage joins, gateway/IC/port/bridge limits, road audit, and all 19 BRFs unchanged.
- After the existing ordinary-road audit passes, a rejected BRouter route may provide endpoint coordinates. Candidate only for a unique user waypoint or shared loop base, 301–1500m (proposal bound, not acceptance threshold). No gate correction. No automatic network retries. No route adoption.
- Regional preview propagates the proposal to the initial Dig UI. Explicit confirmation changes the user pin; the old coordinate remains in the status. Recalculate and audit both directions. Identical successful stages may reuse in-memory cache; the old checkpoint is not restored for a different plan.
- No nearest-road preflight, independent local/general-profile reconnection, ferry-specific review UI, persisted original/road-point pairing, map candidate markers, or full real-device acceptance yet. The map control only fits the coordinate range. Phase 6.1 is not complete.
- Unit tests and targeted regression are configured on this branch. Actual run results must be checked separately.
