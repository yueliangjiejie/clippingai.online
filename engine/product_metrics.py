"""本地自愿反馈统计；不收素材正文，不推断缺失反馈，不自动改策略。"""
from datetime import datetime, timedelta, timezone


def summarize(batches: list[dict], now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    edits = {"caption_edit": 0, "clip_delete": 0, "template_change": 0, "bgm_change": 0}
    generated = evaluated = direct = rework = total_edits = pending_approval = 0
    usage: dict[str, list[datetime]] = {}
    for batch in batches:
        if not batch.get("metrics_opt_in"):
            continue
        if batch.get("confirmed_at") and batch.get("client_id"):
            usage.setdefault(batch["client_id"], []).append(datetime.fromisoformat(batch["confirmed_at"]))
        for hook, output in batch["outputs"].items():
            if output["status"] != "done":
                continue
            generated += 1
            events = [e for e in batch.get("edit_events", {}).values() if e["hook"] == hook]
            for event in events:
                edits[event["action"]] += 1
            feedback = output.get("product_feedback")
            if feedback is None:
                continue
            evaluated += 1
            total_edits += len(events)
            is_direct = feedback["usable"] and not events and output.get("release_status") == "approved"
            direct += int(is_direct)
            rework += int(not feedback["usable"] or bool(events))
            pending_approval += int(feedback["usable"] and not events and output.get("release_status") != "approved")
    mature = repeat = additional = 0
    for dates in usage.values():
        first = min(dates)
        if first + timedelta(days=7) > now:
            continue
        mature += 1
        count = sum(first <= date < first + timedelta(days=7) for date in dates)
        repeat += int(count > 1)
        additional += max(count - 1, 0)
    return {
        "opted_in_generated_outputs": generated, "evaluated_outputs": evaluated,
        "missing_feedback_outputs": generated - evaluated,
        "usable_feedback_but_pending_approval": pending_approval,
        "directly_usable_rate": direct / evaluated if evaluated else None,
        "rework_rate": rework / evaluated if evaluated else None,
        "average_edit_events_per_evaluated_output": total_edits / evaluated if evaluated else None,
        "observed_edit_events": edits,
        "seven_day": {"mature_clients": mature, "pending_clients": len(usage) - mature,
                      "repeat_rate": repeat / mature if mature else None,
                      "average_additional_batches": additional / mature if mature else None},
        "scope": "仅自愿加入且有反馈的数据；client_id 未认证，动作由前端调用上报，缺失上报不代表没有修改；下载不视为可用",
    }
