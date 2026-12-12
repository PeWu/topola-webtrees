<?php

/**
 * See LICENSE.md file for further details.
 */

declare(strict_types=1);

namespace LilaElephant\Webtrees\Topola;

use Fig\Http\Message\StatusCodeInterface;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Mime;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Serves static assets of the bundled Topola Viewer SPA from resources/viewer/.
 */
class ViewerHandler implements RequestHandlerInterface
{
    private const MIME_TYPES = [
        'html'  => 'text/html; charset=UTF-8',
        'js'    => 'application/javascript; charset=UTF-8',
        'mjs'   => 'application/javascript; charset=UTF-8',
        'css'   => 'text/css; charset=UTF-8',
        'json'  => 'application/json; charset=UTF-8',
        'woff2' => 'font/woff2',
        'woff'  => 'font/woff',
        'ttf'   => 'font/ttf',
        'otf'   => 'font/otf',
        'svg'   => 'image/svg+xml',
        'png'   => 'image/png',
        'jpg'   => 'image/jpeg',
        'jpeg'  => 'image/jpeg',
        'gif'   => 'image/gif',
        'webp'  => 'image/webp',
        'ico'   => 'image/x-icon',
    ];

    private string $viewerDir;

    public function __construct(string $viewerDir)
    {
        $this->viewerDir = $viewerDir;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $file = (string) $request->getAttribute('file', '');

        if (
            $file === ''
            || str_starts_with($file, '/')
            || str_contains($file, '..')
            || str_contains($file, '\\')
            || str_contains($file, "\0")
        ) {
            throw new HttpNotFoundException();
        }

        $baseDir = realpath($this->viewerDir);

        if ($baseDir === false) {
            throw new HttpNotFoundException();
        }

        $fullPath = realpath($baseDir . DIRECTORY_SEPARATOR . $file);

        if (
            $fullPath === false
            || !str_starts_with($fullPath, $baseDir . DIRECTORY_SEPARATOR)
            || !is_file($fullPath)
        ) {
            throw new HttpNotFoundException();
        }

        $content = file_get_contents($fullPath);

        if ($content === false) {
            throw new HttpNotFoundException();
        }

        $extension = strtolower(pathinfo($fullPath, PATHINFO_EXTENSION));
        $mimeType  = self::MIME_TYPES[$extension] ?? Mime::TYPES[strtoupper($extension)] ?? Mime::DEFAULT_TYPE;

        $rewriteUrls = Validator::attributes($request)->boolean('rewrite_urls', false);
        if (!$rewriteUrls && in_array($extension, ['html', 'css', 'js', 'mjs'], true)) {
            $content = $this->rewriteForUglyUrls($content, $extension, $baseDir, $request);
        }

        $cacheControl = str_starts_with($file, 'assets/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache';

        return response($content, StatusCodeInterface::STATUS_OK, [
            'cache-control' => $cacheControl,
            'content-type'  => $mimeType,
        ]);
    }

    /**
     * Rewrite relative asset references when webtrees uses ugly URLs (?route=...).
     */
    private function rewriteForUglyUrls(
        string $content,
        string $extension,
        string $baseDir,
        ServerRequestInterface $request
    ): string {
        $baseUrl     = Validator::attributes($request)->string('base_url', '');
        $basePath    = rtrim((string) (parse_url($baseUrl, PHP_URL_PATH) ?: ''), '/');
        $routePrefix = $basePath . '/topola-viewer/';

        $assetsDir  = $baseDir . DIRECTORY_SEPARATOR . 'assets';
        $assetFiles = [];

        if (is_dir($assetsDir)) {
            foreach (scandir($assetsDir) ?: [] as $entry) {
                if ($entry !== '.' && $entry !== '..' && is_file($assetsDir . DIRECTORY_SEPARATOR . $entry)) {
                    $assetFiles[] = $entry;
                }
            }
        }

        $replacements = [];

        if ($extension === 'html') {
            foreach ($assetFiles as $name) {
                $target = './index.php?route=' . $routePrefix . 'assets/' . $name;
                $replacements['./assets/' . $name] = $target;
            }
            $replacements['href="favicon.png"'] = 'href="./index.php?route=' . $routePrefix . 'favicon.png"';
        } elseif ($extension === 'css') {
            foreach ($assetFiles as $name) {
                $target = './index.php?route=' . $routePrefix . 'assets/' . $name;
                $replacements['url(./' . $name . ')']   = 'url(' . $target . ')';
                $replacements['url("./' . $name . '")'] = 'url("' . $target . '")';
                $replacements["url('./" . $name . "')"] = "url('" . $target . "')";
            }
        } else {
            foreach ($assetFiles as $name) {
                $target = './index.php?route=' . $routePrefix . 'assets/' . $name;
                $replacements['./assets/' . $name] = $target;
                $replacements['./' . $name]        = $target;
                $replacements['`' . $name . '`']   = '`' . $target . '`';
                $replacements['"' . $name . '"']   = '"' . $target . '"';
                $replacements["'" . $name . "'"]   = "'" . $target . "'";
            }
        }

        return $replacements === [] ? $content : strtr($content, $replacements);
    }
}
