import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user_optional
from app.models.user import User
from app.services.billing_service import BillingService

router = APIRouter(prefix="/billing", tags=["Billing & Credits"])


class QuoteRequest(BaseModel):
    plan_tier: str
    billing_cycle: Optional[str] = "monthly"
    addon_ids: List[str] = Field(default_factory=list)


class CheckoutRequest(BaseModel):
    plan_tier: str
    billing_cycle: Optional[str] = "monthly"  # monthly | annual
    addon_ids: List[str] = Field(default_factory=list)
    use_saved_card: bool = False
    card_name: Optional[str] = ""
    billing_email: Optional[str] = ""
    card_number: Optional[str] = ""
    exp: Optional[str] = ""
    cvc: Optional[str] = ""
    billing_company: Optional[str] = None
    billing_address: Optional[str] = None
    tax_id: Optional[str] = None


class SavePaymentMethodRequest(BaseModel):
    card_name: str
    billing_email: str
    card_number: str
    exp: str
    cvc: str
    billing_company: Optional[str] = None
    billing_address: Optional[str] = None
    tax_id: Optional[str] = None


class UpdateBillingProfileRequest(BaseModel):
    billing_name: Optional[str] = None
    billing_email: Optional[str] = None
    billing_company: Optional[str] = None
    billing_address: Optional[str] = None
    tax_id: Optional[str] = None
    auto_renew: Optional[bool] = None


class InviteRequest(BaseModel):
    email: str
    role: Optional[str] = "member"


class DeductRequest(BaseModel):
    scan_type: str  # code_security | secrets | dependencies
    target_repo: str


@router.get("/gateway-status", summary="Get configured payment processor status")
async def get_gateway_status(db: AsyncSession = Depends(get_db)):
    return BillingService(db).get_gateway_status()


@router.get("/plans", summary="Get authoritative subscription plans, add-ons, and product access matrix")
async def get_pricing_plans(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).get_pricing_catalog(user=current_user)


@router.post("/quote", summary="Calculate server-authoritative subscription quote and product entitlements")
async def calculate_pricing_quote(
    payload: QuoteRequest,
    db: AsyncSession = Depends(get_db),
):
    return BillingService(db).calculate_quote(
        plan_tier=payload.plan_tier,
        billing_cycle=payload.billing_cycle or "monthly",
        addon_ids=payload.addon_ids,
    )


@router.get("/overview", summary="Get billing and credits overview")
async def get_billing_overview(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).get_overview(user=current_user)


@router.get("/transactions", summary="List credit usage transactions")
async def get_credit_transactions(
    limit: int = Query(50, ge=1, le=200),
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).get_transactions(user=current_user, limit=limit)


@router.get("/invoices", summary="List billing invoices")
async def get_billing_invoices(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).get_invoices(user=current_user)


@router.get("/invoices/download-all", summary="Download all billing invoices as a ZIP archive")
async def download_all_invoices_zip(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    zip_bytes = await BillingService(db).download_all_invoices_zip(user=current_user)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="kavach_invoices.zip"'},
    )


@router.get("/invoices/download/{invoice_number}", summary="Download single invoice PDF")
async def download_single_invoice_pdf(
    invoice_number: str,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    pdf_bytes, filename = await BillingService(db).download_invoice_pdf(
        invoice_number=invoice_number, user=current_user
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/payment-method", summary="Validate via Luhn and save payment card metadata")
async def save_payment_method(
    payload: SavePaymentMethodRequest,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).save_payment_method(
        user=current_user,
        org_id=None,
        card_number=payload.card_number,
        exp=payload.exp,
        cvc=payload.cvc,
        card_name=payload.card_name,
        billing_email=payload.billing_email,
        billing_company=payload.billing_company,
        billing_address=payload.billing_address,
        tax_id=payload.tax_id,
    )


@router.delete("/payment-method", summary="Remove saved payment card")
async def remove_payment_method(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).remove_payment_method(user=current_user, org_id=None)


@router.patch("/profile", summary="Update billing contact, address, tax ID, and auto-renew")
async def update_billing_profile(
    payload: UpdateBillingProfileRequest,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).update_billing_profile(
        user=current_user,
        org_id=None,
        billing_name=payload.billing_name,
        billing_email=payload.billing_email,
        billing_company=payload.billing_company,
        billing_address=payload.billing_address,
        tax_id=payload.tax_id,
        auto_renew=payload.auto_renew,
    )


@router.post("/checkout", summary="Process subscription upgrade payment")
async def process_checkout(
    payload: CheckoutRequest,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).process_checkout(
        user=current_user,
        org_id=None,
        plan_tier=payload.plan_tier,
        billing_cycle=payload.billing_cycle or "monthly",
        addon_ids=payload.addon_ids,
        use_saved_card=payload.use_saved_card,
        card_name=payload.card_name or "",
        billing_email=payload.billing_email or "",
        card_number=payload.card_number or "",
        exp=payload.exp or "",
        cvc=payload.cvc or "",
        billing_company=payload.billing_company,
        billing_address=payload.billing_address,
        tax_id=payload.tax_id,
    )


@router.post("/downgrade", summary="Downgrade subscription plan to Free")
async def downgrade_subscription(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).downgrade_to_free(user=current_user, org_id=None)


@router.post("/cancel", summary="Cancel current subscription plan")
async def cancel_subscription(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).cancel_subscription(user=current_user, org_id=None)


@router.post("/resume", summary="Resume a cancelled subscription renewal")
async def resume_subscription(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).resume_subscription(user=current_user, org_id=None)


@router.get("/team", summary="Get team members and seat usage")
async def get_team_members(
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).get_team(user=current_user)


@router.post("/team/invite", summary="Invite a teammate")
async def invite_teammate(
    payload: InviteRequest,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).invite_teammate(
        inviter=current_user,
        org_id=None,
        email=payload.email,
        role=payload.role or "member",
    )


@router.delete("/team/invite/{invitation_id}", summary="Revoke a pending team invitation")
async def revoke_team_invitation(
    invitation_id: str,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).revoke_invitation(user=current_user, invitation_id=invitation_id)


@router.post("/deduct", summary="Deduct credits for a scan execution")
async def deduct_scan_credits(
    payload: DeductRequest,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await BillingService(db).deduct_scan_credits(
        user=current_user,
        org_id=None,
        scan_type=payload.scan_type,
        target_repo=payload.target_repo,
    )
