from __future__ import annotations

import copy
from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.task_manager import DeliveryMode, SqlAlchemyTaskStore, TaskManager
from app.dependencies import get_db
from app.models.task_links import GenerationTaskLink
from app.schemas.studio.shots import ShotVideoPromptPackRead
from app.services.film.generated_video import (
    VIDEO_ATTEMPT_RELATION_TYPE,
    VIDEO_RELATION_TYPE,
    apply_video_attempt_decision,
    build_run_args,
    list_video_attempts,
    preview_prompt_and_images,
)
from app.services.studio.shot_status import mark_shot_generating
from app.tasks.execute_task import enqueue_task_execution
from app.schemas.common import ApiResponse, created_response, success_response

from .common import TaskCreated, _CreateOnlyTask
from .video_request import VideoGenerationTaskRequest

router = APIRouter()


class VideoPromptPreviewResponse(BaseModel):
    prompt: str = Field(..., description="最终用于视频生成的提示词")
    images: list[str] = Field(default_factory=list, description="关联参考图 file_id 列表")
    pack: ShotVideoPromptPackRead | None = Field(None, description="视频提示词预览上下文包")


class VideoAttemptsTaskRequest(VideoGenerationTaskRequest):
    """批量视频尝试任务请求。"""

    attempts_count: int = Field(1, ge=1, le=8, description="本次创建的视频尝试次数")
    auto_apply_selected: bool = Field(False, description="尝试完成后是否自动写回镜头当前视频")


class VideoAttemptsCreated(BaseModel):
    """批量视频尝试任务创建结果。"""

    task_ids: list[str] = Field(default_factory=list, description="已创建的视频尝试任务 ID")


class VideoAttemptRead(BaseModel):
    """视频尝试任务及工作台选择状态。"""

    task_id: str = Field(..., description="任务 ID")
    status: str = Field(..., description="任务运行状态")
    progress: int = Field(..., ge=0, le=100, description="任务进度")
    error: str = Field("", description="任务错误信息")
    result: dict[str, Any] | None = Field(None, description="任务结果")
    created_at_ts: float | None = Field(None, description="任务创建时间戳")
    updated_at_ts: float | None = Field(None, description="任务更新时间戳")
    started_at_ts: float | None = Field(None, description="任务开始时间戳")
    finished_at_ts: float | None = Field(None, description="任务结束时间戳")
    file_id: str | None = Field(None, description="本次尝试生成的视频文件 ID")
    link_status: str = Field(..., description="尝试选择状态：todo / accepted / rejected")
    attempt_index: int | None = Field(None, description="尝试序号，从 1 开始")
    attempt_count: int | None = Field(None, description="同批尝试总数")
    auto_apply_selected: bool = Field(False, description="完成后是否自动写回镜头")


class VideoAttemptDecisionRequest(BaseModel):
    """视频尝试采用/拒绝请求。"""

    status: Literal["accepted", "rejected"] = Field(..., description="决策状态")
    reject_reason: str | None = Field(None, description="拒绝原因（MVP 仅尽量记录）")


@router.post(
    "/tasks/video/preview-prompt",
    response_model=ApiResponse[VideoPromptPreviewResponse],
    status_code=200,
    summary="视频提示词预览",
)
async def preview_video_generation_prompt(
    body: VideoGenerationTaskRequest,
    db: AsyncSession = Depends(get_db),
) -> ApiResponse[VideoPromptPreviewResponse]:
    """预览视频生成的提示词与自动关联参考图。"""
    prompt, images, pack = await preview_prompt_and_images(
        db,
        shot_id=body.shot_id,
        reference_mode=body.reference_mode,
        prompt=body.prompt,
        images=body.images,
    )
    return success_response(VideoPromptPreviewResponse(prompt=prompt, images=images, pack=pack))


@router.post(
    "/tasks/video",
    response_model=ApiResponse[TaskCreated],
    status_code=201,
    summary="视频生成（任务版）",
)
async def create_video_generation_task(
    body: VideoGenerationTaskRequest,
    db: AsyncSession = Depends(get_db),
) -> ApiResponse[TaskCreated]:
    """创建视频生成任务并后台执行，结果通过 /tasks/{task_id}/result 获取。"""

    store = SqlAlchemyTaskStore(db)
    tm = TaskManager(store=store, strategies={})
    run_args = await build_run_args(
        db,
        shot_id=body.shot_id,
        reference_mode=body.reference_mode,
        prompt=body.prompt,
        images=body.images,
        ratio=body.ratio,
    )

    task_record = await tm.create(
        task=_CreateOnlyTask(),
        mode=DeliveryMode.async_polling,
        task_kind="video_generation",
        run_args=run_args,
    )
    db.add(
        GenerationTaskLink(
            task_id=task_record.id,
            resource_type="video",
            relation_type=VIDEO_RELATION_TYPE,
            relation_entity_id=body.shot_id,
        )
    )
    await mark_shot_generating(db, shot_id=body.shot_id)

    # 确保任务记录已提交，避免后台 runner 新 session 查询不到任务行而无法更新状态。
    await db.commit()

    enqueue_task_execution(task_record.id)
    return created_response(TaskCreated(task_id=task_record.id))


@router.post(
    "/tasks/video/attempts",
    response_model=ApiResponse[VideoAttemptsCreated],
    status_code=201,
    summary="批量创建视频生成尝试",
)
async def create_video_attempt_tasks(
    body: VideoAttemptsTaskRequest,
    db: AsyncSession = Depends(get_db),
) -> ApiResponse[VideoAttemptsCreated]:
    """为同一镜头创建多个视频生成尝试任务，供工作台后续采用或拒绝。"""

    store = SqlAlchemyTaskStore(db)
    tm = TaskManager(store=store, strategies={})
    base_run_args = await build_run_args(
        db,
        shot_id=body.shot_id,
        reference_mode=body.reference_mode,
        prompt=body.prompt,
        images=body.images,
        ratio=body.ratio,
    )

    task_ids: list[str] = []
    for index in range(1, body.attempts_count + 1):
        run_args = copy.deepcopy(base_run_args)
        run_args.update(
            {
                "relation_type": VIDEO_ATTEMPT_RELATION_TYPE,
                "attempt_index": index,
                "attempt_count": body.attempts_count,
                "auto_apply_selected": body.auto_apply_selected,
            }
        )
        task_record = await tm.create(
            task=_CreateOnlyTask(),
            mode=DeliveryMode.async_polling,
            task_kind="video_generation",
            run_args=run_args,
        )
        task_ids.append(task_record.id)
        db.add(
            GenerationTaskLink(
                task_id=task_record.id,
                resource_type="video",
                relation_type=VIDEO_ATTEMPT_RELATION_TYPE,
                relation_entity_id=body.shot_id,
            )
        )

    await mark_shot_generating(db, shot_id=body.shot_id)
    await db.commit()

    for task_id in task_ids:
        enqueue_task_execution(task_id)
    return created_response(VideoAttemptsCreated(task_ids=task_ids))


@router.get(
    "/tasks/video/attempts/{shot_id}",
    response_model=ApiResponse[list[VideoAttemptRead]],
    status_code=200,
    summary="列出镜头视频生成尝试",
)
async def list_video_attempt_tasks(
    shot_id: str,
    db: AsyncSession = Depends(get_db),
) -> ApiResponse[list[VideoAttemptRead]]:
    """列出某个镜头的全部视频尝试任务及选择状态。"""

    items = await list_video_attempts(db, shot_id=shot_id)
    return success_response([VideoAttemptRead.model_validate(item) for item in items])


@router.post(
    "/tasks/video/attempts/{task_id}/decision",
    response_model=ApiResponse[VideoAttemptRead],
    status_code=200,
    summary="采用或拒绝视频生成尝试",
)
async def decide_video_attempt_task(
    task_id: str,
    body: VideoAttemptDecisionRequest,
    db: AsyncSession = Depends(get_db),
) -> ApiResponse[VideoAttemptRead]:
    """更新视频尝试选择状态，采用时写回 Shot.generated_video_file_id。"""

    item = await apply_video_attempt_decision(
        db,
        task_id=task_id,
        status=body.status,
        reject_reason=body.reject_reason,
    )
    await db.commit()
    return success_response(VideoAttemptRead.model_validate(item))
