<?php
// Lists the input types, reasoning levels and image quality options supported by each reviewed model.
declare(strict_types=1);

// GET /v1/models reports access, not capabilities. Only list reviewed models
// that support our Responses API schema or JPEG generation request. Keep
// snapshots explicit so an unfamiliar suffix cannot inherit unsafe options.
// https://developers.openai.com/api/docs/models
// https://developers.openai.com/api/docs/guides/reasoning
// https://developers.openai.com/api/reference/resources/images/methods/generate/
function modelCapabilities(string $id): ?array {
    $efforts = [];
    $qualities = [];
    switch ($id) {
        case 'gpt-image-2':
        case 'gpt-image-2-2026-04-21':
            $qualities = ['auto', 'low', 'medium', 'high'];
            break;
        case 'gpt-image-2.5-flare':
        case 'gpt-image-2.5-flare-2026-09-08':
        case 'gpt-image-2.5-sunburst':
        case 'gpt-image-2.5-sunburst-2026-09-08':
        case 'gpt-image-2.6-flare':
        case 'gpt-image-2.6-sunburst':
            $qualities = ['auto', 'low', 'medium', 'high', 'xhigh', 'max'];
            break;
        case 'gpt-4.1':
        case 'gpt-4.1-2025-04-14':
        case 'gpt-4.1-mini':
        case 'gpt-4.1-mini-2025-04-14':
        case 'gpt-4o':
        case 'gpt-4o-2024-08-06':
        case 'gpt-4o-2024-11-20':
        case 'gpt-4o-mini':
        case 'gpt-4o-mini-2024-07-18':
            break;
        case 'gpt-5.1':
        case 'gpt-5.1-2025-11-13':
            $efforts = ['none', 'low', 'medium', 'high'];
            break;
        case 'gpt-5.2':
        case 'gpt-5.2-2025-12-11':
        case 'gpt-5.4':
        case 'gpt-5.4-2026-03-05':
        case 'gpt-5.4-mini':
        case 'gpt-5.4-mini-2026-03-17':
        case 'gpt-5.4-nano':
        case 'gpt-5.4-nano-2026-03-17':
        case 'gpt-5.5':
        case 'gpt-5.5-2026-04-23':
            $efforts = ['none', 'low', 'medium', 'high', 'xhigh'];
            break;
        case 'gpt-5.5-pro':
        case 'gpt-5.5-pro-2026-04-23':
            $efforts = ['medium', 'high', 'xhigh'];
            break;
        case 'gpt-5.6':
        case 'gpt-5.6-luna':
        case 'gpt-5.6-sol':
        case 'gpt-5.6-terra':
        case 'gpt-6-luna':
        case 'gpt-6-sol':
        case 'gpt-6.1-terra':
            $efforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];
            break;
        case 'gpt-6-astra':
        case 'gpt-6.1-sol':
        case 'gpt-6.2-astra':
        case 'gpt-6.2-sol':
        case 'gpt-6.3-astra':
            $efforts = ['low', 'medium', 'high', 'xhigh', 'max'];
            break;
        default:
            return null;
    }
    return ['kind' => $qualities ? 'cover' : 'text', 'vision' => !$qualities,
        'efforts' => $efforts, 'qualities' => $qualities];
}
