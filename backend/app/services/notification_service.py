"""Centralized Notification Service for Kavach Platform.

Authoritative notification orchestrator coordinating:
- Backend Event Ingestion
- User & Workspace Preference Checking
- Template Rendering via EmailTemplateService
- Real SMTP Delivery via EmailService
- Idempotency & Duplicate Prevention
- Delivery Tracking in EmailDeliveryLog
"""

import asyncio
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.models.account import UserNotificationPreferences
from app.models.email_models import EmailDeliveryLog, WorkspaceNotificationSettings
from app.services.email_service import EmailService
from app.services.email_template_service import email_template_service, EMAIL_TEMPLATES

logger = logging.getLogger("kavach.notification_service")


# Track background delivery tasks so asyncio never garbage-collects an in-flight email
_PENDING_EMAIL_TASKS: set[asyncio.Task] = set()

# Categories considered essential/mandatory security & transactional communications (cannot be unsubscribed)
MANDATORY_CATEGORIES = {
    "founder_welcome",
    "account_welcome",
    "auth_email_verification",
    "auth_password_reset_requested",
    "auth_password_changed",
    "auth_email_changed",
    "billing_payment_failed",
    "account_deletion_confirmed",
    "finding_critical_detected",
    "support_inquiry_admin_alert",
    "support_inquiry_confirmation",
    "support_ticket_reply",
}


class NotificationService:
    """
    Centralized, enterprise-grade notification service for Kavach.
    Sends real emails via SMTP, enforces idempotency, respects user preferences,
    and logs immutable delivery records.
    """

    def __init__(self, db: Optional[AsyncSession] = None):
        self.db = db
        self.email_sender = EmailService()
        self.settings = get_settings()

    async def _get_db_session(self):
        """Helper to get a database session if none was injected."""
        if self.db is not None:
            return self.db, False
        return AsyncSessionLocal(), True

    async def should_send_email(
        self,
        session: AsyncSession,
        template_id: str,
        user_id: Optional[str] = None,
        workspace_id: Optional[str] = None,
    ) -> Tuple[bool, str]:
        """
        Evaluates whether an email should be sent based on mandatory policies,
        user notification preferences, and workspace settings.
        Returns: (should_send: bool, reason: str)
        """
        # 1. Mandatory security & authentication emails are always delivered
        if template_id in MANDATORY_CATEGORIES:
            return True, "Mandatory security/transactional notice"

        # 2. Check user notification preferences if user_id is provided
        if user_id:
            try:
                user_uuid = uuid.UUID(str(user_id))
                stmt = select(UserNotificationPreferences).where(
                    UserNotificationPreferences.user_id == user_uuid
                )
                res = await session.execute(stmt)
                user_prefs = res.scalar_one_or_none()

                if user_prefs:
                    # Sign-in notifications
                    if template_id == "auth_new_signin_detected":
                        if not getattr(user_prefs, "email_login_alerts", True):
                            return False, "User disabled login alert emails"

                    # Scan notifications
                    if template_id in ("scan_started", "scan_completed", "scan_failed"):
                        if not getattr(user_prefs, "email_scan_completed", True):
                            return False, "User disabled scan completion emails"

                    # Security alerts & findings
                    if template_id in ("findings_new_detected", "finding_resolved", "remediation_pr_created"):
                        if not getattr(user_prefs, "email_security_alerts", True):
                            return False, "User disabled non-critical security alert emails"

                    # Weekly digest / general updates
                    if template_id in ("billing_renewal_reminder", "billing_trial_ending"):
                        if not getattr(user_prefs, "email_weekly_digest", True):
                            return False, "User disabled routine digest and billing reminder emails"
            except Exception as e:
                logger.warning(f"Error checking user notification preferences for user {user_id}: {e}")

        # 3. Check workspace notification settings if workspace_id is provided
        if workspace_id:
            try:
                w_stmt = select(WorkspaceNotificationSettings).where(
                    WorkspaceNotificationSettings.workspace_id == str(workspace_id)
                )
                w_res = await session.execute(w_stmt)
                w_settings = w_res.scalar_one_or_none()

                if w_settings:
                    if not w_settings.email_enabled:
                        return False, "Workspace disabled email notifications"
                    if w_settings.critical_only_mode and template_id not in MANDATORY_CATEGORIES:
                        return False, "Workspace is in critical-only notification mode"
            except Exception as e:
                logger.warning(f"Error checking workspace settings for {workspace_id}: {e}")

        return True, "Allowed by preferences"

    async def dispatch(
        self,
        template_id: str,
        recipient_email: str,
        context: Dict[str, Any],
        user_id: Optional[str] = None,
        project_id: Optional[str] = None,
        workspace_id: Optional[str] = None,
        event_id: Optional[str] = None,
        idempotency_key: Optional[str] = None,
        sync_delivery: bool = False,
        reply_to: Optional[str] = None,
        sender_display: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Dispatches an authoritative email notification with template validation,
        idempotency check, preference check, real SMTP/Resend delivery, and delivery logging.
        """
        if not recipient_email or "@" not in recipient_email:
            logger.error(f"Cannot dispatch email: invalid recipient '{recipient_email}'")
            return {"success": False, "status": "INVALID_RECIPIENT", "error": "Invalid recipient email"}

        clean_recipient = recipient_email.strip()
        session, should_close = await self._get_db_session()
        log_id = str(uuid.uuid4())
        auto_idempotency_key = idempotency_key or f"{template_id}:{clean_recipient}:{event_id or log_id[:12]}"
        safe_context = {
            k: v
            for k, v in (context or {}).items()
            if not str(k).lower().endswith("password")
            and not str(k).lower().endswith("secret")
            and not str(k).lower().endswith("token")
        }

        try:
            # 1. Idempotency Check: Prevent duplicate email sends
            stmt = select(EmailDeliveryLog).where(
                EmailDeliveryLog.idempotency_key == auto_idempotency_key
            )
            existing = (await session.execute(stmt)).scalar_one_or_none()
            if existing and existing.status in ("SENT", "DELIVERED"):
                logger.info(f"Duplicate email prevented by idempotency key: {auto_idempotency_key}")
                return {
                    "success": True,
                    "deduplicated": True,
                    "delivery_log_id": existing.id,
                    "status": existing.status,
                }

            # 2. Preference Check
            can_send, reason = await self.should_send_email(
                session=session,
                template_id=template_id,
                user_id=user_id,
                workspace_id=workspace_id,
            )

            # 3. Render Subject, HTML and Plain Text
            tpl_def = email_template_service.get_template_def(template_id)
            subject, html_body, text_body = email_template_service.render(template_id, context)

            if not can_send:
                logger.info(f"Email skipped due to preferences: {template_id} to {clean_recipient} ({reason})")
                log_entry = EmailDeliveryLog(
                    id=log_id,
                    recipient_email=clean_recipient,
                    template_id=template_id,
                    category=tpl_def["category"],
                    subject=subject,
                    status="SKIPPED_PREFERENCE",
                    error_message=reason,
                    idempotency_key=auto_idempotency_key,
                    event_id=event_id,
                    user_id=str(user_id) if user_id else None,
                    project_id=str(project_id) if project_id else None,
                    workspace_id=str(workspace_id) if workspace_id else None,
                    context_data=safe_context,
                )
                session.add(log_entry)
                await session.commit()
                return {
                    "success": True,
                    "skipped": True,
                    "delivery_log_id": log_id,
                    "status": "SKIPPED_PREFERENCE",
                    "reason": reason,
                }

            # 4. Honest Delivery Provider Readiness Check (no fake QUEUED/SENT when unconfigured)
            delivery_cfg = self.email_sender.get_delivery_config_status()
            if not delivery_cfg["configured"]:
                logger.warning(f"Email {template_id} to {clean_recipient} not sent: {delivery_cfg['reason']}")
                log_entry = EmailDeliveryLog(
                    id=log_id,
                    recipient_email=clean_recipient,
                    template_id=template_id,
                    category=tpl_def["category"],
                    subject=subject,
                    status="NOT_CONFIGURED",
                    provider="none",
                    error_message=delivery_cfg["reason"],
                    idempotency_key=auto_idempotency_key,
                    event_id=event_id,
                    user_id=str(user_id) if user_id else None,
                    project_id=str(project_id) if project_id else None,
                    workspace_id=str(workspace_id) if workspace_id else None,
                    context_data=safe_context,
                )
                session.add(log_entry)
                await session.commit()
                return {
                    "success": False,
                    "delivery_log_id": log_id,
                    "template_id": template_id,
                    "recipient": clean_recipient,
                    "status": "NOT_CONFIGURED",
                    "subject": subject,
                    "error": delivery_cfg["reason"],
                }

            # 5. Create Initial Delivery Log (QUEUED)
            log_entry = EmailDeliveryLog(
                id=log_id,
                recipient_email=clean_recipient,
                template_id=template_id,
                category=tpl_def["category"],
                subject=subject,
                status="QUEUED",
                provider=delivery_cfg["provider"],
                idempotency_key=auto_idempotency_key,
                event_id=event_id,
                user_id=str(user_id) if user_id else None,
                project_id=str(project_id) if project_id else None,
                workspace_id=str(workspace_id) if workspace_id else None,
                context_data=safe_context,
            )
            session.add(log_entry)
            await session.commit()

            resolved_sender = sender_display or f"Kavach Security <{self.email_sender.default_sender}>"

            # 6. Execute Real Delivery
            async def _execute_send() -> Dict[str, Any]:
                delivery_session = AsyncSessionLocal()
                try:
                    from email.mime.multipart import MIMEMultipart
                    from email.mime.text import MIMEText

                    msg = MIMEMultipart("alternative")
                    msg["Subject"] = subject
                    msg["From"] = resolved_sender
                    msg["To"] = clean_recipient
                    if reply_to:
                        msg["Reply-To"] = reply_to

                    msg.attach(MIMEText(text_body, "plain"))
                    msg.attach(MIMEText(html_body, "html"))

                    send_res = await asyncio.to_thread(
                        self.email_sender._send_sync,
                        msg,
                        clean_recipient,
                        html_body,
                        text_body,
                    )

                    log_update_stmt = select(EmailDeliveryLog).where(EmailDeliveryLog.id == log_id)
                    cur_log = (await delivery_session.execute(log_update_stmt)).scalar_one_or_none()
                    if cur_log:
                        cur_log.status = "SENT"
                        cur_log.sent_at = datetime.now(timezone.utc)
                        cur_log.provider = send_res.get("provider", delivery_cfg["provider"])
                        cur_log.provider_message_id = send_res.get("provider_message_id")
                        cur_log.error_message = None
                        await delivery_session.commit()
                    logger.info(f"Email {template_id} delivered to {clean_recipient} via {send_res.get('provider')}")
                    return {"delivered": True, "send_res": send_res}
                except Exception as exc:
                    logger.error(f"Failed to deliver email {template_id} to {clean_recipient}: {exc}", exc_info=True)
                    log_update_stmt = select(EmailDeliveryLog).where(EmailDeliveryLog.id == log_id)
                    cur_log = (await delivery_session.execute(log_update_stmt)).scalar_one_or_none()
                    if cur_log:
                        cur_log.status = "FAILED"
                        cur_log.error_message = str(exc)[:1000]
                        cur_log.retry_count += 1
                        await delivery_session.commit()
                    return {"delivered": False, "error": str(exc)}
                finally:
                    await delivery_session.close()

            if sync_delivery:
                exec_outcome = await _execute_send()
                final_status = "SENT" if exec_outcome.get("delivered") else "FAILED"
                return {
                    "success": bool(exec_outcome.get("delivered")),
                    "delivery_log_id": log_id,
                    "template_id": template_id,
                    "recipient": clean_recipient,
                    "status": final_status,
                    "subject": subject,
                    "error": exec_outcome.get("error"),
                }

            task = asyncio.create_task(_execute_send())
            _PENDING_EMAIL_TASKS.add(task)
            task.add_done_callback(_PENDING_EMAIL_TASKS.discard)

            return {
                "success": True,
                "delivery_log_id": log_id,
                "template_id": template_id,
                "recipient": clean_recipient,
                "status": "QUEUED",
                "subject": subject,
            }

        except Exception as e:
            logger.error(f"Error in NotificationService.dispatch: {e}", exc_info=True)
            return {"success": False, "status": "FAILED", "error": str(e)}
        finally:
            if should_close:
                await session.close()

    async def flush_pending_deliveries(self) -> None:
        """Awaits any tracked background email tasks currently queued in this event loop."""
        if _PENDING_EMAIL_TASKS:
            await asyncio.gather(*list(_PENDING_EMAIL_TASKS), return_exceptions=True)

    async def dispatch_auth_notifications(
        self,
        *,
        user_id: str,
        recipient_email: str,
        user_name: Optional[str] = None,
        is_new_user: bool = False,
        include_login_alert: bool = True,
        workspace_name: Optional[str] = None,
        auth_method: str = "oauth",
        client_ip: str = "127.0.0.1",
        device_info: str = "Web Browser",
        location: str = "Unknown",
        session_id: Optional[str] = None,
        sync_delivery: bool = False,
    ) -> Dict[str, Any]:
        """
        Unified transactional auth notification dispatcher:
        - Sends Founder Welcome Email on first-time account creation (idempotent per user_id)
        - Sends New Sign-In Security Alert on login sessions when enabled
        """
        from app.core.config import get_frontend_base_url

        settings = get_settings()
        frontend_base = get_frontend_base_url(settings)
        display_name = (user_name or "").strip() or recipient_email.split("@")[0]
        first_name = display_name.split()[0] if display_name else "there"
        now_str = datetime.now(timezone.utc).strftime("%b %d, %Y, %I:%M %p (UTC)")

        results: Dict[str, Any] = {}

        if is_new_user:
            founder_name = getattr(settings, "founder_name", "Mayur Bharvad")
            reply_addr = getattr(settings, "founder_email", None) or self.email_sender.default_sender
            results["founder_welcome"] = await self.dispatch(
                template_id="founder_welcome",
                recipient_email=recipient_email,
                context={
                    "first_name": first_name,
                    "user_email": recipient_email,
                    "workspace_name": workspace_name or f"{display_name}'s Workspace",
                    "workspace_url": f"{frontend_base}/onboarding",
                    "created_at": now_str,
                    "founder_name": founder_name,
                    "founder_title": getattr(settings, "founder_title", "Founder, Kavach Security"),
                },
                user_id=user_id,
                idempotency_key=f"founder_welcome:{user_id}",
                sync_delivery=sync_delivery,
                reply_to=reply_addr,
                sender_display=f"{founder_name} (Kavach) <{self.email_sender.default_sender}>",
            )

        if include_login_alert:
            ip_parts = str(client_ip or "").split(".")
            masked_ip = f"{ip_parts[0]}.{ip_parts[1]}.*.*" if len(ip_parts) == 4 else (client_ip or "Recorded")
            results["login_alert"] = await self.dispatch(
                template_id="auth_new_signin_detected",
                recipient_email=recipient_email,
                context={
                    "user_email": recipient_email,
                    "sign_in_time": now_str,
                    "device": f"{device_info} ({auth_method})",
                    "coarse_location": location,
                    "masked_ip": masked_ip,
                    "sessions_url": f"{frontend_base}/settings?tab=security",
                },
                user_id=user_id,
                event_id=session_id,
                idempotency_key=f"login_alert:{user_id}:{session_id}" if session_id else None,
                sync_delivery=sync_delivery,
            )
        return results

    async def dispatch_scan_outcome_notifications(
        self,
        *,
        recipient_email: str,
        scan_id: str,
        project_name: str,
        findings: List[Any],
        scan_status: str = "COMPLETED",
        project_id: Optional[str] = None,
        user_id: Optional[str] = None,
        branch: str = "main",
        commit_hash: Optional[str] = None,
        findings_url: Optional[str] = None,
        error_reason: Optional[str] = None,
        sync_delivery: bool = False,
    ) -> Dict[str, Any]:
        """
        Unified scan outcome email dispatcher for ScanService, TaskWorker, and webhook scans:
        - Sends scan_failed when overall status is FAILED
        - Sends scan_completed with real severity counts otherwise
        - Sends finding_critical_detected when critical findings > 0
        """
        from app.core.config import get_frontend_base_url

        if not recipient_email or "@" not in recipient_email:
            return {"skipped": True, "reason": "No valid recipient email for scan owner"}

        settings = get_settings()
        frontend_base = get_frontend_base_url(settings)
        target_url = findings_url or f"{frontend_base}/code"
        now_str = datetime.now(timezone.utc).strftime("%b %d, %Y, %I:%M %p (UTC)")

        counts = {"critical": 0, "high": 0, "medium": 0, "low": 0}
        first_critical = None
        for f in findings or []:
            sev = str(getattr(f, "severity", None) or (f.get("severity") if isinstance(f, dict) else "") or "").lower()
            if sev == "critical":
                counts["critical"] += 1
                if not first_critical:
                    first_critical = f
            elif sev == "high":
                counts["high"] += 1
            elif sev == "medium":
                counts["medium"] += 1
            elif sev == "low":
                counts["low"] += 1

        results: Dict[str, Any] = {}
        if str(scan_status).upper() == "FAILED":
            err_text = (error_reason or "Scanner execution failed")[:200]
            results["scan_failed"] = await self.dispatch(
                template_id="scan_failed",
                recipient_email=recipient_email,
                context={
                    "project_name": project_name,
                    "scan_type": "Security Pipeline",
                    "branch": branch,
                    "failed_at": now_str,
                    "safe_error_summary": err_text,
                    "error_reason": err_text,
                    "scan_id": scan_id,
                    "scan_details_url": target_url,
                    "scan_logs_url": target_url,
                },
                user_id=user_id,
                project_id=project_id,
                event_id=scan_id,
                idempotency_key=f"scan_failed:{scan_id}",
                sync_delivery=sync_delivery,
            )
            return results

        results["scan_completed"] = await self.dispatch(
            template_id="scan_completed",
            recipient_email=recipient_email,
            context={
                "project_name": project_name,
                "scan_type": "Unified Security Scan",
                "branch": branch,
                "commit_hash": (commit_hash[:7] if commit_hash else "HEAD"),
                "completed_at": now_str,
                "scanned_at": now_str,
                "critical_count": counts["critical"],
                "high_count": counts["high"],
                "medium_count": counts["medium"],
                "low_count": counts["low"],
                "scan_results_url": target_url,
                "findings_url": target_url,
            },
            user_id=user_id,
            project_id=project_id,
            event_id=scan_id,
            idempotency_key=f"scan_completed:{scan_id}",
            sync_delivery=sync_delivery,
        )

        if counts["critical"] > 0 and first_critical is not None:
            f_title = getattr(first_critical, "title", None) or (first_critical.get("title") if isinstance(first_critical, dict) else "Critical Vulnerability")
            f_path = getattr(first_critical, "file_path", None) or (first_critical.get("file_path") if isinstance(first_critical, dict) else "repository")
            f_rule = getattr(first_critical, "rule_id", None) or (first_critical.get("rule_id") if isinstance(first_critical, dict) else "CRIT-01")
            results["critical_finding"] = await self.dispatch(
                template_id="finding_critical_detected",
                recipient_email=recipient_email,
                context={
                    "project_name": project_name,
                    "finding_id": str(f_rule)[:40],
                    "finding_title": str(f_title)[:140],
                    "severity": "Critical",
                    "affected_asset": str(f_path or "repository")[:140],
                    "detected_at": now_str,
                    "finding_url": target_url,
                    "review_finding_url": target_url,
                },
                user_id=user_id,
                project_id=project_id,
                event_id=scan_id,
                idempotency_key=f"finding_critical:{scan_id}",
                sync_delivery=sync_delivery,
            )
        return results

    async def list_logs(
        self,
        recipient: Optional[str] = None,
        template_id: Optional[str] = None,
        category: Optional[str] = None,
        status: Optional[str] = None,
        project_id: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> Dict[str, Any]:
        """Queries delivery logs with administrative filtering and accurate total count."""
        session, should_close = await self._get_db_session()
        try:
            filters = []
            if recipient:
                filters.append(EmailDeliveryLog.recipient_email.ilike(f"%{recipient}%"))
            if template_id:
                filters.append(EmailDeliveryLog.template_id == template_id)
            if category:
                filters.append(EmailDeliveryLog.category == category)
            if status:
                filters.append(EmailDeliveryLog.status == status)
            if project_id:
                filters.append(EmailDeliveryLog.project_id == project_id)

            stmt = select(EmailDeliveryLog).order_by(EmailDeliveryLog.created_at.desc())
            count_stmt = select(EmailDeliveryLog.id)
            for flt in filters:
                stmt = stmt.where(flt)
                count_stmt = count_stmt.where(flt)

            res = await session.execute(stmt.offset(offset).limit(limit))
            logs = res.scalars().all()
            total_count = len((await session.execute(count_stmt)).scalars().all())

            return {
                "total": total_count,
                "items": [
                    {
                        "id": log.id,
                        "recipient_email": log.recipient_email,
                        "template_id": log.template_id,
                        "category": log.category,
                        "subject": log.subject,
                        "status": log.status,
                        "provider": log.provider,
                        "provider_message_id": log.provider_message_id,
                        "error_message": log.error_message,
                        "retry_count": log.retry_count,
                        "sent_at": log.sent_at.isoformat() if log.sent_at else None,
                        "created_at": log.created_at.isoformat() if log.created_at else None,
                        "project_id": log.project_id,
                        "event_id": log.event_id,
                    }
                    for log in logs
                ],
            }
        finally:
            if should_close:
                await session.close()


# Global singleton instance
notification_service = NotificationService()
