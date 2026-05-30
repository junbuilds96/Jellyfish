from app.services.film.generated_video import (
    REQUIRED_FRAMES_BY_MODE,
    VIDEO_ATTEMPT_RELATION_TYPE,
    VIDEO_RELATION_TYPE,
    apply_video_attempt_decision,
    build_run_args,
    list_video_attempts,
    load_provider_config_by_model,
    persist_generated_video_for_task_link,
    persist_generated_video_to_shot,
    preview_prompt_and_images,
    resolve_default_video_model,
    run_video_generation_task,
    validate_images_count,
    validate_shot_and_duration,
)

__all__ = [
    "REQUIRED_FRAMES_BY_MODE",
    "VIDEO_ATTEMPT_RELATION_TYPE",
    "VIDEO_RELATION_TYPE",
    "apply_video_attempt_decision",
    "build_run_args",
    "list_video_attempts",
    "load_provider_config_by_model",
    "persist_generated_video_for_task_link",
    "persist_generated_video_to_shot",
    "preview_prompt_and_images",
    "resolve_default_video_model",
    "run_video_generation_task",
    "validate_images_count",
    "validate_shot_and_duration",
]

from app.services.film.shot_frame_prompt_tasks import (
    build_run_args as build_shot_frame_prompt_run_args,
    normalize_frame_type,
    relation_type_for_frame,
    run_shot_frame_prompt_task,
)

__all__ += [
    "build_shot_frame_prompt_run_args",
    "normalize_frame_type",
    "relation_type_for_frame",
    "run_shot_frame_prompt_task",
]
