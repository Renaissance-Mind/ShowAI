#ifndef SHOWAI_ANALYTIC_PATH_CHECKED_HPP
#define SHOWAI_ANALYTIC_PATH_CHECKED_HPP
#ifndef SHOWAI_ANALYTIC_PATH_H
#include "include/analytic-path.h"
#endif

namespace showai_boundary { class RawAnalyticCapture; }
namespace showai_analytic_internal {
struct CommandPoints { double start[2]{}, origin[2]{}; };

// The vertex span starts at this patch and lives only for the callback.
struct PatchVisitor {
    void *context;
    SAInkStatus (*visit)(void *, const CommandPoints &, const SAAnalyticPatch &,
                        const SAAnalyticVertex *);

    template<class F> explicit PatchVisitor(F &f) : context(&f),
        visit([](void *context, const CommandPoints &points, const SAAnalyticPatch &patch,
                 const SAAnalyticVertex *vertices) {
            return static_cast<SAInkStatus>((*static_cast<F *>(context))(points, patch, vertices));
        }) {}
};

#if defined(__wasm__)
#define SHOWAI_ANALYTIC_PLAN_VISIBILITY "hidden"
#else
#define SHOWAI_ANALYTIC_PLAN_VISIBILITY "default"
#endif
class __attribute__((visibility(SHOWAI_ANALYTIC_PLAN_VISIBILITY))) CheckedEmissionPlan final {
    const SAInkPathCommand *const commands_;
    const uint32_t count_;
    const double *const original_matrix_;
    const SAAnalyticBudget *const original_budget_;
    double matrix_[6]{};
    SAAnalyticBudget budget_{};
    SAAnalyticCounts required_{};
    SAInkStatus status_;
    CheckedEmissionPlan(const SAInkPathCommand *, uint32_t, const double *,
                        const SAAnalyticBudget *);
    CheckedEmissionPlan(const SAInkPathCommand *, uint32_t, const double *,
                        const SAAnalyticBudget *, const PatchVisitor *);
    SAInkStatus emit(SAAnalyticPatch *, uint32_t, SAAnalyticVertex *, uint32_t,
                     SAAnalyticCounts *) const;
    SAInkStatus emit_to(SAAnalyticPatch *, uint32_t, SAAnalyticVertex *, uint32_t,
                        SAAnalyticCounts &, const PatchVisitor *) const;
    CheckedEmissionPlan(const CheckedEmissionPlan &) = delete;
    CheckedEmissionPlan &operator=(const CheckedEmissionPlan &) = delete;
    friend class showai_boundary::RawAnalyticCapture;
    friend SAInkStatus (::sa_analytic_path_build)(const SAInkPathCommand *, uint32_t,
        const double *, const SAAnalyticBudget *, SAAnalyticPatch *, uint32_t,
        SAAnalyticVertex *, uint32_t, SAAnalyticCounts *);
};
#undef SHOWAI_ANALYTIC_PLAN_VISIBILITY
#ifdef SHOWAI_ANALYTIC_WALK_COUNTERS
struct WalkWork { uint64_t counts, emissions; };
__attribute__((visibility("hidden"))) void reset_walk_work();
__attribute__((visibility("hidden"))) WalkWork walk_work();
#endif
}
#endif
