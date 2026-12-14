<?php

/**
 * See LICENSE.md file for further details.
 */

declare(strict_types=1);

namespace LilaElephant\Webtrees\Topola;

use Aura\Router\RouterContainer;
use Exception;
use Fig\Http\Message\RequestMethodInterface;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Contracts\UserInterface;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\Middleware\AuthNotRobot;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleChartInterface;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleThemeInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\GedcomExportService;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\View;
use LilaElephant\Webtrees\Topola\Traits\ModuleChartTrait;
use LilaElephant\Webtrees\Topola\Traits\ModuleCustomTrait;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Topola module class.
 * @author  Someone
 * @inspiration  Rico Sonntag <mail@ricosonntag.de>
 * @license https://opensource.org/licenses/GPL-3.0 GNU General Public License v3.0
 * @link    https://github.com/PeWu/topola-webtrees/
 */
class Module extends AbstractModule implements ModuleCustomInterface, ModuleChartInterface, RequestHandlerInterface
{
    use ModuleCustomTrait;
    use ModuleChartTrait;

    private const ROUTE_DEFAULT     = 'topola';
    private const ROUTE_DEFAULT_URL = '/tree/{tree}/topola/{xref}';
    private const ROUTE_VIEWER      = 'topola-viewer';
    private const ROUTE_VIEWER_URL  = '/topola-viewer/{file}';
    private const LIVE_VIEWER_URL   = 'https://pewu.github.io/topola-viewer/';

    /**
     * @var string
     */
    private const GITHUB_REPO = 'PeWu/topola-webtrees';

    /**
     * @var string
     */
    public const CUSTOM_AUTHOR = 'PeWu';

    /**
     * @var string
     */
    public const CUSTOM_VERSION = '2.4.0';

    /**
     * @var string
     */
    public const CUSTOM_SUPPORT_URL = 'https://github.com/' . self::GITHUB_REPO . '/issues';

    /**
     * @var string
     */
    public const CUSTOM_LATEST_VERSION = 'https://api.github.com/repos/' . self::GITHUB_REPO . '/releases/latest';

    /**
     * The current theme instance.
     *
     * @var ModuleThemeInterface
     */
    private $theme;

    /**
     * Initialization.
     */
    public function boot(): void
    {
        /** @var RouterContainer $routerContainer */
        $routerContainer = Registry::container()->get(RouterContainer::class);

        $routerContainer->getMap()
            ->get(self::ROUTE_DEFAULT, self::ROUTE_DEFAULT_URL, $this)
            ->allows(RequestMethodInterface::METHOD_POST)
            ->extras(['middleware' => [AuthNotRobot::class]]);

        $routerContainer->getMap()
            ->get(self::ROUTE_VIEWER, self::ROUTE_VIEWER_URL, new ViewerHandler($this->resourcesFolder() . 'viewer'))
            ->tokens(['file' => '[A-Za-z0-9._/-]+']);

        $this->theme = Registry::container()->get(ModuleThemeInterface::class);

        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');
    }

    /**
     * How should this module be identified in the control panel, etc.?
     *
     * @return string
     */
    public function title(): string
    {
        return I18N::translate('Interactive tree (Topola)');
    }

    /**
     * A sentence describing what this module does.
     *
     * @return string
     */
    public function description(): string
    {
        return I18N::translate('Opens the Topola Genealogy Viewer interactive familty tree.');
    }

    /**
     * Where does this module store its resources
     *
     * @return string
     */
    public function resourcesFolder(): string
    {
        return __DIR__ . '/../resources/';
    }

    /**
     * Handles a request and produces a response.
     *
     * @param ServerRequestInterface $request
     *
     * @return ResponseInterface
     * @throws Exception
     */
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = $request->getAttribute('tree');
        $user = $request->getAttribute('user');
        $xref = $request->getAttribute('xref');

        if (!$tree instanceof Tree || !$user instanceof UserInterface) {
            throw new HttpNotFoundException();
        }

        Auth::checkComponentAccess($this, ModuleChartInterface::class, $tree, $user);

        // Convert POST requests into GET requests for pretty URLs.
        // This also updates the name above the form, which wont get updated if only a POST request is used
        if ($request->getMethod() === RequestMethodInterface::METHOD_POST) {
            $params = (array) $request->getParsedBody();

            return redirect(route(self::ROUTE_DEFAULT, [
                'tree'                    => $tree->name(),
                'xref'                    => $params['xref']
            ]));
        }

        $individual = Registry::individualFactory()->make($xref, $tree);
        $individual = Auth::checkIndividualAccess($individual, false, true);

        $ajaxUrl = route('module', [
            'module' => $this->name(),
            'action' => 'gedcom',
            'tree'   => $individual->tree()->name(),
            'xref'   => $individual->xref(),
        ]);

        return $this->viewResponse(
            $this->name() . '::chart',
            [
                'title'         => $this->getPageTitle($individual),
                'moduleName'    => $this->name(),
                'ajaxUrl'       => $ajaxUrl,
                'viewerUrl'     => $this->getViewerUrl($individual),
                'individual'    => $individual,
                'tree'          => $tree,
                'javascript'    => $this->assetUrl('js/topola.js'),
            ]
        );
    }

    /**
     * Returns the iframe URL for either the bundled local viewer or the hosted live viewer.
     */
    private function getViewerUrl(Individual $individual): string
    {
        $bundledIndex = $this->resourcesFolder() . 'viewer/index.html';
        $indi         = rawurlencode($individual->xref());

        if (is_file($bundledIndex)) {
            $baseUrl = route(self::ROUTE_VIEWER, [
                'file' => 'index.html',
                'v'    => (string) filemtime($bundledIndex),
            ]);

            return $baseUrl . '#/view?indi=' . $indi . '&embedded=true';
        }

        return self::LIVE_VIEWER_URL . '#/view?indi=' . $indi . '&utm_source=webtrees&embedded=true';
    }

    /**
     * Returns the page title.
     *
     * @param Individual $individual The individual used in the current chart
     *
     * @return string
     */
    private function getPageTitle(Individual $individual): string
    {
        $title = I18N::translate('Interactive tree (Topola)');

        if ($individual->canShowName()) {
            $title = I18N::translate('Interactive tree (Topola): %s', $individual->fullName());
        }

        return $title;
    }

    /**
     * Gedcom action.
     *
     * @param ServerRequestInterface $request The current HTTP request
     *
     * @return ResponseInterface
     *
     * @throws Exception
     */
    public function getGedcomAction(ServerRequestInterface $request): ResponseInterface
    {
        /** @var AuthNotRobot $authNotRobot */
        $authNotRobot = Registry::container()->get(AuthNotRobot::class);
        $handler      = fn (ServerRequestInterface $req): ResponseInterface => $this->exportGedcom($req);

        return $authNotRobot->process($request, new class ($handler) implements RequestHandlerInterface {
            /** @var callable(ServerRequestInterface): ResponseInterface */
            private $handler;

            public function __construct(callable $handler)
            {
                $this->handler = $handler;
            }

            public function handle(ServerRequestInterface $request): ResponseInterface
            {
                return ($this->handler)($request);
            }
        });
    }

    /**
     * Export privatized GEDCOM data for the current user.
     *
     * @param ServerRequestInterface $request The current HTTP request
     *
     * @return ResponseInterface
     *
     * @throws Exception
     */
    private function exportGedcom(ServerRequestInterface $request): ResponseInterface
    {
        $tree = $request->getAttribute('tree');
        $user = $request->getAttribute('user');

        if (!$tree instanceof Tree || !$user instanceof UserInterface) {
            throw new HttpNotFoundException();
        }

        Auth::checkComponentAccess($this, ModuleChartInterface::class, $tree, $user);

        $xref       = (string) ($request->getQueryParams()['xref'] ?? '');
        $individual = Registry::individualFactory()->make($xref, $tree);

        Auth::checkIndividualAccess($individual, false, true);

        $service = Registry::container()->get(GedcomExportService::class);
        $output  = $service->export($tree, false, 'UTF-8', Auth::accessLevel($tree, $user), 'CRLF');
        $gedcom  = stream_get_contents($output);
        $gedcom  = $this->addMediaUrls($gedcom, $tree, $user);

        return response($gedcom, 200, ['content-type' => 'text/plain; charset=UTF-8']);
    }

    /**
     * Replace portrait media file names with small inline (data:) thumbnails, and
     * strip all other local FILE paths (and any resulting empty OBJE records and
     * their links) so local media filenames and folder structures are not leaked
     * or rendered as broken links in the viewer. External http(s):// URLs are
     * preserved.
     */
    private function addMediaUrls(string $gedcom, Tree $tree, UserInterface $user): string
    {
        // Only people's own pictures are shown in the chart, so only media linked
        // directly to an individual (level 1 OBJE on an INDI record) get a thumbnail.
        // Media linked only from source citations (record images, transcripts) are
        // not thumbnailed; making thumbnails for hundreds of those made the chart very slow.
        $wanted = [];
        if (preg_match_all('/^0 @[^@]+@ INDI[ \t]*(?:\r?\n(?:[1-9][^\r\n]*(?:\r?\n|$))*)?/m', $gedcom, $indis)) {
            foreach ($indis[0] as $indi) {
                if (preg_match_all('/^1[ \t]+OBJE[ \t]+@([^@]+)@[ \t]*(?=\r?\n|$)/m', $indi, $links)) {
                    foreach ($links[1] as $id) {
                        $wanted[$id] = true;
                    }
                }
            }
        }

        $accessLevel  = Auth::accessLevel($tree, $user);
        $imageFactory = Registry::imageFactory();
        $eol          = strpos($gedcom, "\r\n") !== false ? "\r\n" : "\n";
        $removedObje  = [];

        $result = preg_replace_callback(
            '/^0 @([^@]+)@ OBJE[ \t]*(?:\r?\n(?:[1-9][^\r\n]*(?:\r?\n|$))*|$)/m',
            function (array $m) use ($tree, $user, $accessLevel, $wanted, $imageFactory, $eol, &$removedObje): string {
                $xref  = $m[1];
                $block = $m[0];

                $trailingEol = '';
                if (substr($block, -2) === "\r\n") {
                    $trailingEol = "\r\n";
                    $block       = substr($block, 0, -2);
                } elseif (substr($block, -1) === "\n") {
                    $trailingEol = "\n";
                    $block       = substr($block, 0, -1);
                }

                $lines = preg_split('/\r?\n/', $block);
                if ($lines === false || $lines === []) {
                    $removedObje[$xref] = true;

                    return '';
                }

                $headerLine = array_shift($lines);
                $subtrees   = $this->splitChildSubtrees($lines, 1);

                $mediaFilesByName = [];
                if (isset($wanted[$xref])) {
                    $media = Registry::mediaFactory()->make($xref, $tree);
                    if ($media !== null && $media->canShow($accessLevel)) {
                        foreach ($media->mediaFiles() as $file) {
                            $mediaFilesByName[$file->filename()][] = $file;
                        }
                    }
                }

                $keptLines        = [];
                $hasSurvivingFile = false;

                foreach ($subtrees as $subtree) {
                    if (!preg_match('/^1[ \t]+FILE(?: (.*)|[ \t]*)$/', $subtree[0], $fm)) {
                        foreach ($subtree as $line) {
                            $keptLines[] = $line;
                        }
                        continue;
                    }

                    [$fileRef, $nonContinuationChildren] = $this->parseFileSubtree($subtree, 1, $fm[1] ?? '');

                    $matchedFile = null;
                    if (isset($mediaFilesByName[$fileRef]) && $mediaFilesByName[$fileRef] !== []) {
                        $matchedFile = array_shift($mediaFilesByName[$fileRef]);
                    }

                    // Preserve external http(s):// links as-is (unfolded so long URLs remain valid in topola-viewer).
                    $trimmedRef = trim($fileRef);
                    if (preg_match('#^https?://#i', $trimmedRef) === 1) {
                        $keptLines[] = '1 FILE ' . $trimmedRef;
                        foreach ($nonContinuationChildren as $childLine) {
                            $keptLines[] = $childLine;
                        }
                        $hasSurvivingFile = true;
                        continue;
                    }

                    // Replace eligible local portrait images with inline data: thumbnails.
                    if (
                        $matchedFile !== null
                        && !$matchedFile->isExternal()
                        && $matchedFile->isImage()
                        && strtolower(trim($matchedFile->type())) !== 'document'
                    ) {
                        $addWatermark = $imageFactory->thumbnailNeedsWatermark($matchedFile, $user);
                        $response     = $imageFactory->mediaFileThumbnailResponse($matchedFile, 300, 300, 'contain', $addWatermark);
                        $mime         = $response->getHeaderLine('content-type');

                        if (
                            !$response->hasHeader('x-thumbnail-exception')
                            && strpos($mime, 'image/') === 0
                            && stripos($mime, 'image/svg+xml') !== 0
                        ) {
                            $url         = 'data:' . $mime . ';base64,' . base64_encode((string) $response->getBody());
                            $keptLines[] = '1 FILE ' . $url;
                            foreach ($nonContinuationChildren as $childLine) {
                                $keptLines[] = $childLine;
                            }
                            $hasSurvivingFile = true;
                            continue;
                        }
                    }

                    // Otherwise strip this unreplaced local FILE subtree (FILE + CONC/CONT/FORM/TYPE/TITL).
                }

                if (!$hasSurvivingFile) {
                    $removedObje[$xref] = true;

                    return '';
                }

                return implode($eol, array_merge([$headerLine], $keptLines)) . $trailingEol;
            },
            $gedcom
        );

        $result = $result ?? $gedcom;

        return $this->pruneObjeReferencesAndInlineBlocks($result, $removedObje, $eol);
    }

    /**
     * Group consecutive GEDCOM lines into subtrees starting at the given level.
     *
     * @param string[] $lines
     * @param int      $childLevel
     *
     * @return string[][]
     */
    private function splitChildSubtrees(array $lines, int $childLevel): array
    {
        $subtrees = [];
        $current  = [];

        foreach ($lines as $line) {
            $level = $this->gedcomLineLevel($line);
            if ($level === $childLevel) {
                if ($current !== []) {
                    $subtrees[] = $current;
                }
                $current = [$line];
            } elseif ($current !== []) {
                $current[] = $line;
            }
        }

        if ($current !== []) {
            $subtrees[] = $current;
        }

        return $subtrees;
    }

    /**
     * Reconstruct a FILE tag's value across immediate CONC/CONT continuations and
     * return the non-continuation subordinate lines (e.g. FORM, TYPE, TITL).
     *
     * @param string[] $subtree
     * @param int      $fileLevel
     * @param string   $initialValue
     *
     * @return array{0: string, 1: string[]}
     */
    private function parseFileSubtree(array $subtree, int $fileLevel, string $initialValue): array
    {
        $value                   = $initialValue;
        $nonContinuationChildren = [];
        $contLevel               = $fileLevel + 1;
        $skipBelowLevel          = null;

        for ($i = 1, $count = count($subtree); $i < $count; $i++) {
            $line  = $subtree[$i];
            $level = $this->gedcomLineLevel($line);

            if ($skipBelowLevel !== null) {
                if ($level !== null && $level > $skipBelowLevel) {
                    continue;
                }
                $skipBelowLevel = null;
            }

            if ($level === $contLevel && preg_match('/^\d+[ \t]+(CONC|CONT)(?: (.*)|[ \t]*)$/', $line, $cm)) {
                $chunk = $cm[2] ?? '';
                $value .= ($cm[1] === 'CONT' ? "\n" : '') . $chunk;
                $skipBelowLevel = $contLevel;
                continue;
            }

            $nonContinuationChildren[] = $line;
        }

        return [$value, $nonContinuationChildren];
    }

    /**
     * Remove links to dropped OBJE records (at any level 1+) and sanitize any
     * inline OBJE blocks (GEDCOM 5.5.0 style without an XREF pointer).
     *
     * @param string              $gedcom
     * @param array<string, bool> $removedObje
     * @param string              $eol
     *
     * @return string
     */
    private function pruneObjeReferencesAndInlineBlocks(string $gedcom, array $removedObje, string $eol): string
    {
        $hasInlineObje = preg_match('/^[1-9]\d*[ \t]+OBJE(?=[ \t]|$)(?![ \t]+@[^@]+@[ \t]*(?:\r?\n|$))/m', $gedcom) === 1;
        if ($removedObje === [] && !$hasInlineObje) {
            return $gedcom;
        }

        $lines = preg_split('/\r?\n/', $gedcom);
        if ($lines === false) {
            return $gedcom;
        }

        $out   = [];
        $count = count($lines);
        $i     = 0;

        while ($i < $count) {
            $line = $lines[$i];

            if (preg_match('/^([1-9]\d*)[ \t]+OBJE[ \t]+@([^@]+)@[ \t]*$/', $line, $om)) {
                $objeLevel = (int) $om[1];
                if (isset($removedObje[$om[2]])) {
                    $i++;
                    while ($i < $count) {
                        $nextLevel = $this->gedcomLineLevel($lines[$i]);
                        if ($nextLevel === null || $nextLevel <= $objeLevel) {
                            break;
                        }
                        $i++;
                    }
                    continue;
                }
            } elseif (preg_match('/^([1-9]\d*)[ \t]+OBJE(?:[ \t]+.*)?$/', $line, $om)) {
                $objeLevel   = (int) $om[1];
                $inlineLines = [];
                $i++;
                while ($i < $count) {
                    $nextLevel = $this->gedcomLineLevel($lines[$i]);
                    if ($nextLevel === null || $nextLevel <= $objeLevel) {
                        break;
                    }
                    $inlineLines[] = $lines[$i];
                    $i++;
                }

                $fileLevel        = $objeLevel + 1;
                $subtrees         = $this->splitChildSubtrees($inlineLines, $fileLevel);
                $keptInlineLines  = [];
                $hasSurvivingFile = false;

                foreach ($subtrees as $subtree) {
                    if (!preg_match('/^' . $fileLevel . '[ \t]+FILE(?: (.*)|[ \t]*)$/', $subtree[0], $fm)) {
                        foreach ($subtree as $subLine) {
                            $keptInlineLines[] = $subLine;
                        }
                        continue;
                    }

                    [$fileRef, $nonContinuationChildren] = $this->parseFileSubtree($subtree, $fileLevel, $fm[1] ?? '');
                    $trimmedRef = trim($fileRef);
                    if (preg_match('#^https?://#i', $trimmedRef) === 1) {
                        $keptInlineLines[] = $fileLevel . ' FILE ' . $trimmedRef;
                        foreach ($nonContinuationChildren as $childLine) {
                            $keptInlineLines[] = $childLine;
                        }
                        $hasSurvivingFile = true;
                    }
                }

                if ($hasSurvivingFile) {
                    $out[] = $line;
                    foreach ($keptInlineLines as $keptLine) {
                        $out[] = $keptLine;
                    }
                }
                continue;
            }

            $out[] = $line;
            $i++;
        }

        return implode($eol, $out);
    }

    /**
     * Extract the numeric GEDCOM level at the start of a line, or null if none.
     */
    private function gedcomLineLevel(string $line): ?int
    {
        if (preg_match('/^(\d+)[ \t]+/', $line, $m)) {
            return (int) $m[1];
        }

        return null;
    }

    /**
     * Get the raw gedcom URL. The "xref" parameter must be the last one as the URL gets appended
     * with the clicked individual id in order to load the required chart data.
     *
     * @param Individual $individual
     *
     * @return string
     */
    private function getGedcomRoute(Individual $individual): string
    {
        return route('module', [
            'module'      => $this->name(),
            'action'      => 'gedcom',
            'xref'        => $individual->xref(),
            'tree'        => $individual->tree()->name(),
        ]);
    }
}
