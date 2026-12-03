"""Authentication endpoints: Google sign-in, demo dev login, session info and
logout. The session lives in an httpOnly cookie; no token is ever returned
in a response body."""

from fastapi import APIRouter, Response, status

from app.api.deps import AuthServiceDep, CurrentUserDep, SettingsDep
from app.core.security import clear_session_cookie, set_session_cookie
from app.schemas.common import ErrorResponse
from app.schemas.user import AuthConfigRead, DevLoginRequest, GoogleLoginRequest, UserRead

router = APIRouter(prefix="/auth", tags=["auth"])

_UNAUTHENTICATED = {401: {"model": ErrorResponse, "description": "NOT_AUTHENTICATED"}}


@router.get("/config", response_model=AuthConfigRead, summary="Public sign-in configuration")
async def get_auth_config(auth: AuthServiceDep) -> AuthConfigRead:
    return auth.config()


@router.post(
    "/google",
    response_model=UserRead,
    responses={
        401: {"model": ErrorResponse, "description": "INVALID_GOOGLE_TOKEN"},
        503: {"model": ErrorResponse, "description": "AUTH_NOT_CONFIGURED"},
    },
    summary="Sign in with a Google ID token; sets the session cookie",
)
async def sign_in_with_google(
    payload: GoogleLoginRequest,
    response: Response,
    auth: AuthServiceDep,
    settings: SettingsDep,
) -> UserRead:
    user, token = await auth.login_with_google(payload.credential)
    set_session_cookie(response, token, settings)
    return user.to_read()


@router.post(
    "/dev-login",
    response_model=UserRead,
    responses={404: {"model": ErrorResponse, "description": "Dev login is disabled"}},
    summary="Demo-only email sign-in (AUTH_DEV_LOGIN=true); sets the session cookie",
)
async def dev_login(
    payload: DevLoginRequest,
    response: Response,
    auth: AuthServiceDep,
    settings: SettingsDep,
) -> UserRead:
    user, token = await auth.dev_login(payload.email, payload.name)
    set_session_cookie(response, token, settings)
    return user.to_read()


@router.get("/me", response_model=UserRead, responses=_UNAUTHENTICATED, summary="Current user")
async def get_me(user: CurrentUserDep) -> UserRead:
    return user.to_read()


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Sign out; clears the session cookie",
)
async def logout(settings: SettingsDep) -> Response:
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    clear_session_cookie(response, settings)
    return response
