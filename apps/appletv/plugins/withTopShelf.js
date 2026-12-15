// Adds the Top Shelf extension (targets/top-shelf) to the prebuilt tvOS project: what Lithium shows
// above its icon on the Apple TV's Home Screen. The app and the extension share an app group, where
// the app leaves the newest titles (modules/top-shelf).
const { withDangerousMod, withEntitlementsPlist, withXcodeProject } = require('expo/config-plugins')
const fs = require('node:fs')
const path = require('node:path')

const NAME = 'TopShelf'
const GROUP = 'group.computer.lithium.client'

const plist = (body) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${body}
</dict>
</plist>
`

const infoPlist = (config) =>
  plist(`  <key>CFBundleDevelopmentRegion</key><string>$(DEVELOPMENT_LANGUAGE)</string>
  <key>CFBundleDisplayName</key><string>${config.name}</string>
  <key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key><string>XPC!</string>
  <key>CFBundleShortVersionString</key><string>${config.version}</string>
  <key>CFBundleVersion</key><string>${config.ios?.buildNumber ?? '1'}</string>
  <key>UIRequiredDeviceCapabilities</key><array><string>arm64</string></array>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoads</key><true/></dict>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key><string>com.apple.tv-top-shelf</string>
    <key>NSExtensionPrincipalClass</key><string>$(PRODUCT_MODULE_NAME).ContentProvider</string>
  </dict>`)

const entitlements = plist(`  <key>com.apple.security.application-groups</key>
  <array><string>${GROUP}</string></array>`)

module.exports = function withTopShelf(config) {
  // The app's side of the group.
  config = withEntitlementsPlist(config, (c) => {
    c.modResults['com.apple.security.application-groups'] = [GROUP]
    return c
  })

  // The extension's files, in ios/TopShelf.
  config = withDangerousMod(config, [
    'ios',
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, NAME)
      fs.mkdirSync(dir, { recursive: true })
      fs.copyFileSync(path.join(c.modRequest.projectRoot, 'targets/top-shelf/ContentProvider.swift'), path.join(dir, 'ContentProvider.swift'))
      fs.writeFileSync(path.join(dir, `${NAME}-Info.plist`), infoPlist(c))
      fs.writeFileSync(path.join(dir, `${NAME}.entitlements`), entitlements)
      return c
    },
  ])

  // Its target, built with the app and embedded in it.
  return withXcodeProject(config, (c) => {
    const project = c.modResults
    if (project.pbxTargetByName(NAME)) return c
    const objects = project.hash.project.objects
    objects.PBXTargetDependency ??= {}
    objects.PBXContainerItemProxy ??= {}

    const group = project.addPbxGroup(['ContentProvider.swift', `${NAME}-Info.plist`, `${NAME}.entitlements`], NAME, NAME)
    const main = project.getFirstProject().firstProject.mainGroup
    objects.PBXGroup[main].children.push({ value: group.uuid, comment: NAME })

    const target = project.addTarget(NAME, 'app_extension', NAME, `${c.ios.bundleIdentifier}.topshelf`)
    project.addBuildPhase(['ContentProvider.swift'], 'PBXSourcesBuildPhase', 'Sources', target.uuid)
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid)
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid)

    const configs = objects.XCBuildConfiguration
    for (const key of Object.keys(configs)) {
      const settings = configs[key].buildSettings
      if (settings?.PRODUCT_NAME !== `"${NAME}"`) continue
      Object.assign(settings, {
        SDKROOT: 'appletvos',
        SUPPORTED_PLATFORMS: '"appletvos appletvsimulator"',
        TARGETED_DEVICE_FAMILY: '3',
        TVOS_DEPLOYMENT_TARGET: '16.4',
        SWIFT_VERSION: '5.0',
        CODE_SIGN_ENTITLEMENTS: `${NAME}/${NAME}.entitlements`,
        CODE_SIGN_STYLE: 'Automatic',
        DEVELOPMENT_TEAM: c.ios.appleTeamId,
        GENERATE_INFOPLIST_FILE: 'NO',
        LD_RUNPATH_SEARCH_PATHS: '"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"',
      })
    }
    return c
  })
}
