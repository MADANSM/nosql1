"""Report endpoints: build a report from live data, export to PDF, keep history."""
from urllib.parse import quote

from fastapi import APIRouter, Query, Response

from app.core.deps import CurrentUser, SessionDep, WriteUser
from app.models.schemas import ReportRequest
from app.services import audit_service, report_service

router = APIRouter(prefix="/reports", tags=["reports"])


def _pdf_response(pdf: bytes, filename: str) -> Response:
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


def _safe_name(text: str) -> str:
    return "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in text)[:60]


@router.post("", status_code=201)
def generate_report(payload: ReportRequest, user: WriteUser, session: SessionDep):
    report = report_service.build_report(
        session, user, payload.entity_id, payload.path_to,
        payload.include_communities, payload.include_graph, payload.title,
    )
    report_id = report_service.save_report(session, user, report, "json")
    report["id"] = report_id
    audit_service.record(session, user["username"], "report.generate", "Report", report_id,
                         report["entity"]["id"])
    return report


@router.post("/pdf")
def export_pdf(payload: ReportRequest, user: WriteUser, session: SessionDep):
    report = report_service.build_report(
        session, user, payload.entity_id, payload.path_to,
        payload.include_communities, payload.include_graph, payload.title,
    )
    report_id = report_service.save_report(session, user, report, "pdf")
    report["id"] = report_id
    pdf = report_service.render_pdf(report)
    audit_service.record(session, user["username"], "report.generate", "Report", report_id,
                         report["entity"]["id"])
    return _pdf_response(pdf, f"{_safe_name(report['title'])}.pdf")


@router.get("")
def history(user: CurrentUser, session: SessionDep, limit: int = Query(50, ge=1, le=200)):
    return {"items": report_service.list_reports(session, limit)}


@router.get("/{report_id}")
def get_report(report_id: str, user: CurrentUser, session: SessionDep):
    return report_service.get_report(session, report_id)


@router.get("/{report_id}/pdf")
def report_pdf(report_id: str, user: CurrentUser, session: SessionDep):
    report = report_service.get_report(session, report_id)
    return _pdf_response(report_service.render_pdf(report), f"{_safe_name(report['title'])}.pdf")


@router.delete("/{report_id}")
def delete_report(report_id: str, user: WriteUser, session: SessionDep):
    report_service.delete_report(session, report_id)
    audit_service.record(session, user["username"], "report.delete", "Report", report_id)
    return {"deleted": report_id}
