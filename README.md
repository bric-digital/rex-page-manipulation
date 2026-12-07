# rex-page-manipulation

## Done marker

After each pass over `page_elements` on a page that has finished parsing, the module adds the class `rex-page-manipulation-done` to the `html` element. Another module that acts on the classes `add_class` rules add, such as rex-local-search, can stop waiting for an element once this class is present and the element is not: the pass that would have tagged it has run. Classes from `add_class` rules with `conditions` are added after their conditions are checked, so they can arrive after the marker.
