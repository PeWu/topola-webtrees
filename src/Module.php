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
    public const CUSTOM_VERSION = '2.3.0';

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
                'individual'    => $individual,
                'tree'          => $tree,
                'javascript'    => $this->assetUrl('js/topola.js'),
            ]
        );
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
     * Replace plain media file names with small inline (data:) thumbnails. The
     * viewer runs in a frame on another site, so it cannot send the webtrees
     * login cookie when fetching picture URLs. (v4: only media linked directly to individuals; v5: not media of type document.)
     */
    private function addMediaUrls(string $gedcom, Tree $tree, UserInterface $user): string
    {
        // Only people's own pictures are shown in the chart, so only media linked
        // directly to an individual (level 1 OBJE on an INDI record) get a thumbnail.
        // Media linked only from source citations (record images, transcripts) are
        // left alone; making thumbnails for hundreds of those made the chart very slow.
        $wanted = [];
        if (preg_match_all('/^0 @[^@]+@ INDI\r?\n(?:[1-9][^\r\n]*\r?\n?)*/m', $gedcom, $indis)) {
            foreach ($indis[0] as $indi) {
                if (preg_match_all('/^1 OBJE @([^@]+)@/m', $indi, $links)) {
                    foreach ($links[1] as $id) {
                        $wanted[$id] = true;
                    }
                }
            }
        }

        $imageFactory = Registry::imageFactory();

        $result = preg_replace_callback(
            '/^0 @([^@]+)@ OBJE\r?\n(?:[1-9][^\r\n]*\r?\n?)*/m',
            function (array $m) use ($tree, $user, $wanted, $imageFactory): string {
                if (!isset($wanted[$m[1]])) {
                    return $m[0];
                }

                $media = Registry::mediaFactory()->make($m[1], $tree);

                if ($media === null || !$media->canShow()) {
                    return $m[0];
                }

                $block = $m[0];

                foreach ($media->mediaFiles() as $file) {
                    if (!$file->isImage()) {
                        continue;
                    }

                    // v5: record images (media type "document", e.g. census pages or
                    // ScotlandsPeople registers) are not portraits, so skip them.
                    if (strtolower($file->type()) === 'document') {
                        continue;
                    }

                    $name         = $file->filename();
                    $addWatermark = $imageFactory->thumbnailNeedsWatermark($file, $user);
                    $response     = $imageFactory->mediaFileThumbnailResponse($file, 300, 300, 'contain', $addWatermark);
                    $mime         = $response->getHeaderLine('content-type');

                    if (strpos($mime, 'image/') !== 0) {
                        continue;
                    }

                    $url = 'data:' . $mime . ';base64,' . base64_encode((string) $response->getBody());
                    $pos = strpos($block, '1 FILE ' . $name);

                    if ($pos !== false) {
                        $block = substr_replace($block, '1 FILE ' . $url, $pos, strlen('1 FILE ' . $name));
                    }
                }

                return $block;
            },
            $gedcom
        );

        return $result ?? $gedcom;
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
